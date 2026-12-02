import "server-only";
import { must } from "./api";
import type { Category } from "./constants";
import { isCleanPath } from "./photo-paths";
import type {
  FeedbackDTO,
  GarmentAttributes,
  GarmentDTO,
  Preferences,
  ProfileDTO,
  RecommendationDTO,
  RecommendationResult,
  StyleProfile,
  TryOnDTO,
} from "./schemas";
import { removeFiles, signedUrls } from "./storage";
import { createAdminClient } from "./supabase/server";

/* Row shapes. Every query below filters by user_id: the admin client bypasses RLS. */

export type ProfileRow = {
  user_id: string;
  photo_path: string | null;
  height_cm: number | null;
  style_profile: StyleProfile | null;
  preferences: Preferences | null;
  consent_at: string | null;
};

export type GarmentRow = {
  id: string;
  user_id: string;
  image_path: string;
  category: Category;
  attributes: GarmentAttributes;
  user_edited: boolean;
  status: "processing" | "ready" | "rejected";
  created_at: string;
};

export type RecommendationRow = {
  id: string;
  user_id: string;
  occasion: string;
  weather: string | null;
  constraints: { must_include?: string; exclude?: string[]; previous?: string[][] };
  result: RecommendationResult;
  model: string | null;
  created_at: string;
};

export type FeedbackRow = FeedbackDTO & { id: string; recommendation_id: string; item_ids: string[] };

export type TryOnRow = {
  id: string;
  user_id: string;
  recommendation_id: string | null;
  rank: number | null;
  garment_ids: string[];
  image_path: string | null;
  provider: string | null;
  status: "processing" | "ready" | "failed";
  error: string | null;
  created_at: string;
};

const db = () => createAdminClient();

export async function getProfileRow(userId: string) {
  return must(await db().from("profiles").select("*").eq("user_id", userId).maybeSingle()) as ProfileRow | null;
}

export async function profileDTO(userId: string, email: string | null): Promise<ProfileDTO> {
  const row = await getProfileRow(userId);
  const urls = await signedUrls([row?.photo_path]);
  return {
    email,
    consent_at: row?.consent_at ?? null,
    height_cm: row?.height_cm ?? null,
    style_profile: row?.style_profile ?? null,
    preferences: row?.preferences ?? {},
    photo_url: row?.photo_path ? (urls.get(row.photo_path) ?? null) : null,
  };
}

export async function listGarmentRows(userId: string) {
  return must(
    await db()
      .from("garments")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "ready")
      .order("created_at", { ascending: false }),
  ) as unknown as GarmentRow[];
}

/** How many times each garment was in an outfit the user marked as worn. */
async function wornCounts(userId: string) {
  const rows = must(
    await db().from("outfit_feedback").select("item_ids").eq("user_id", userId).eq("action", "worn"),
  ) as unknown as { item_ids: string[] }[];
  const counts = new Map<string, number>();
  for (const row of rows) for (const id of row.item_ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

/** Pass `wornFor` (the user id) to include each garment's wear count. */
export async function garmentDTOs(rows: GarmentRow[], wornFor?: string): Promise<GarmentDTO[]> {
  const [urls, worn] = await Promise.all([
    signedUrls(rows.map((r) => r.image_path)),
    wornFor ? wornCounts(wornFor) : null,
  ]);
  return rows.map((r) => ({
    ...(worn ? { worn_count: worn.get(r.id) ?? 0 } : {}),
    id: r.id,
    category: r.category,
    attributes: r.attributes,
    user_edited: r.user_edited,
    url: urls.get(r.image_path) ?? null,
    photo: isCleanPath(r.image_path) ? "clean" : "original",
    created_at: r.created_at,
  }));
}

/** Staleness cut-off: a job still "processing" after this long has died. */
export const TRYON_TIMEOUT_MS = (Number(process.env.TRYON_TIMEOUT_MINUTES) || 5) * 60 * 1000;

export async function tryOnDTOs(rows: TryOnRow[]): Promise<TryOnDTO[]> {
  const urls = await signedUrls(rows.map((r) => r.image_path));
  return rows.map((r) => {
    const stale = r.status === "processing" && Date.now() - Date.parse(r.created_at) > TRYON_TIMEOUT_MS;
    return {
      id: r.id,
      rank: r.rank,
      status: stale ? "failed" : r.status,
      garment_ids: r.garment_ids,
      url: r.status === "ready" && r.image_path ? (urls.get(r.image_path) ?? null) : null,
      error: stale ? "The image took too long to generate. Please try again." : r.error,
    };
  });
}

/** Recommendations with their feedback and try-on images attached. */
export async function recommendationDTOs(userId: string, rows: RecommendationRow[]): Promise<RecommendationDTO[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [feedback, tryons] = await Promise.all([
    db().from("outfit_feedback").select("*").eq("user_id", userId).in("recommendation_id", ids).then(must),
    db()
      .from("tryon_images")
      .select("*")
      .eq("user_id", userId)
      .in("recommendation_id", ids)
      .order("created_at", { ascending: false })
      .then(must),
  ]);
  const tryonDTOs = await tryOnDTOs(tryons as unknown as TryOnRow[]);
  const tryonRec = new Map((tryons as unknown as TryOnRow[]).map((t) => [t.id, t.recommendation_id]));

  return rows.map((r) => {
    // Newest try-on per rank only.
    const seen = new Set<number | null>();
    const mine = tryonDTOs.filter((t) => {
      if (tryonRec.get(t.id) !== r.id || seen.has(t.rank)) return false;
      seen.add(t.rank);
      return true;
    });
    return {
      id: r.id,
      occasion: r.occasion,
      weather: r.weather,
      created_at: r.created_at,
      manual: r.model === "manual",
      result: r.result,
      feedback: (feedback as unknown as FeedbackRow[])
        .filter((f) => f.recommendation_id === r.id)
        .map((f) => ({ rank: f.rank, action: f.action, reason: f.reason })),
      tryons: mine,
    };
  });
}

export async function getRecommendationRow(userId: string, id: string) {
  return must(
    await db().from("recommendations").select("*").eq("user_id", userId).eq("id", id).maybeSingle(),
  ) as unknown as RecommendationRow | null;
}

/** Removes every try-on image a user has (they depend on the profile photo). */
export async function clearTryOns(userId: string) {
  const rows = must(await db().from("tryon_images").select("image_path").eq("user_id", userId)) as unknown as {
    image_path: string | null;
  }[];
  await removeFiles(rows.map((r) => r.image_path));
  must(await db().from("tryon_images").delete().eq("user_id", userId));
}
