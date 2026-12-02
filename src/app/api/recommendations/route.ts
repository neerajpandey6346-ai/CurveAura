import { ApiError, jsonBody, must, route } from "@/lib/api";
import { LIMITS } from "@/lib/constants";
import {
  garmentDTOs,
  getProfileRow,
  getRecommendationRow,
  listGarmentRows,
  recommendationDTOs,
  type FeedbackRow,
  type GarmentRow,
  type RecommendationRow,
} from "@/lib/data";
import { LlmError, recommendOutfits } from "@/lib/llm";
import { RecommendRequestSchema } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/server";
import { recordUsage, usedToday } from "@/lib/usage";
import { canBuildOutfit } from "@/lib/validate-outfits";

export const maxDuration = 120;

/** Past suggestions (newest first) plus the wardrobe needed to draw them. */
export const GET = route(async (_req, user) => {
  const rows = must(
    await createAdminClient()
      .from("recommendations")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30),
  ) as unknown as RecommendationRow[];
  const [recommendations, garments, used] = await Promise.all([
    recommendationDTOs(user.id, rows),
    listGarmentRows(user.id).then((list) => garmentDTOs(list, user.id)),
    usedToday(user.id, "outfit"),
  ]);
  return { recommendations, garments, remaining_today: Math.max(0, LIMITS.outfitRequestsPerDay - used) };
});

/** Turns recent likes and dislikes into short descriptions the stylist can read. */
async function recentFeedback(userId: string, garments: GarmentRow[]) {
  const rows = must(
    await createAdminClient()
      .from("outfit_feedback")
      .select("*")
      .eq("user_id", userId)
      .in("action", ["like", "dislike"])
      .order("created_at", { ascending: false })
      .limit(12),
  ) as unknown as FeedbackRow[];
  const byId = new Map(garments.map((g) => [g.id, g]));
  const describe = (ids: string[]) =>
    ids
      .map((id) => byId.get(id))
      .filter((g): g is GarmentRow => Boolean(g))
      .map((g) => `${g.attributes.primary_color} ${g.attributes.subtype}`)
      .join(" + ");
  const liked: string[] = [];
  const disliked: string[] = [];
  for (const row of rows) {
    const text = describe(row.item_ids);
    if (!text) continue;
    if (row.action === "like") liked.push(text);
    else disliked.push(row.reason ? `${text} (reason: ${row.reason})` : text);
  }
  return { liked, disliked };
}

/** Runs the stylist (call 3) and stores the validated outfits. */
export const POST = route(async (req, user) => {
  const body = await jsonBody(req, RecommendRequestSchema);

  const used = await usedToday(user.id, "outfit");
  if (used >= LIMITS.outfitRequestsPerDay) {
    throw new ApiError(429, `You have used today's ${LIMITS.outfitRequestsPerDay} outfit requests. Come back tomorrow.`);
  }

  // "Show me different ones" repeats an earlier request and avoids what it showed.
  let occasion = body.occasion;
  let weather = body.weather || null;
  let mustInclude = body.must_include;
  let exclude = body.exclude ?? [];
  let previous: string[][] = [];
  if (body.different_from) {
    const earlier = await getRecommendationRow(user.id, body.different_from);
    if (!earlier) throw new ApiError(404, "That suggestion no longer exists.");
    if (earlier.model === "manual") throw new ApiError(400, "That outfit is one you built yourself.");
    occasion = earlier.occasion as typeof occasion;
    weather = earlier.weather;
    mustInclude = earlier.constraints.must_include;
    exclude = earlier.constraints.exclude ?? [];
    previous = [...(earlier.constraints.previous ?? []), ...earlier.result.outfits.map((o) => o.item_ids)];
  }
  if (!occasion) throw new ApiError(400, "Pick an occasion.");

  const profile = await getProfileRow(user.id);
  if (!profile?.style_profile) throw new ApiError(409, "Finish your style profile first.");

  const garments = await listGarmentRows(user.id);
  const owned = new Set(garments.map((g) => g.id));
  // Garments may have been deleted since the earlier request.
  if (mustInclude && !owned.has(mustInclude)) {
    if (body.must_include) throw new ApiError(400, "The item you want to build around is not in your wardrobe.");
    mustInclude = undefined;
  }
  exclude = exclude.filter((id) => owned.has(id));
  if (mustInclude && exclude.includes(mustInclude)) {
    throw new ApiError(400, "The same item cannot be both included and excluded.");
  }
  const usable = garments.filter((g) => !exclude.includes(g.id));
  if (!canBuildOutfit(usable)) {
    throw new ApiError(409, "Add at least one top and one bottom (or a one-piece) before asking for outfits.");
  }

  let result;
  try {
    result = await recommendOutfits({
      styleProfile: { ...profile.style_profile, photo_framing: undefined, height_cm: profile.height_cm },
      preferences: profile.preferences ?? {},
      wardrobe: usable.map((g) => ({ id: g.id, category: g.category, attributes: g.attributes })),
      occasion,
      weather,
      ...(await recentFeedback(user.id, garments)),
      rules: { mustInclude, exclude, previous },
    });
  } catch (err) {
    // Failures are not recorded, so they never count against the daily limit.
    if (err instanceof LlmError) throw new ApiError(err.unavailable ? 503 : 502, err.message);
    throw err;
  }

  const row = must(
    await createAdminClient()
      .from("recommendations")
      .insert({
        user_id: user.id,
        occasion,
        weather,
        constraints: { must_include: mustInclude, exclude, previous },
        result: { outfits: result.outfits, wardrobe_gap: result.wardrobe_gap },
        model: result.model,
      } as never)
      .select("id")
      .single(),
  ) as unknown as { id: string };
  await recordUsage(user.id, "outfit");
  return { id: row.id };
});
