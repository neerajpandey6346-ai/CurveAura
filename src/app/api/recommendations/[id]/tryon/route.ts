import { after } from "next/server";
import { ApiError, idParam, jsonBody, must, route, type IdContext } from "@/lib/api";
import { LIMITS } from "@/lib/constants";
import {
  getProfileRow,
  getRecommendationRow,
  listGarmentRows,
  TRYON_TIMEOUT_MS,
  tryOnDTOs,
  type GarmentRow,
  type TryOnRow,
} from "@/lib/data";
import { photoTooCloseForTryOn, TRYON_PHOTO_HINT, TryOnRequestSchema } from "@/lib/schemas";
import { downloadImage, uploadImage } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/server";
import { generateTryOn, tryOnEnabled, TryOnError, tryOnSupportsLowerBody } from "@/lib/tryon";
import { recordUsage, usedToday } from "@/lib/usage";

// The image is generated after the response is sent; this is the budget for that work.
export const maxDuration = 300;

/**
 * Which garments of an outfit to render, in order.
 * - A full-length photo (and a provider that can dress legs): top, then bottom.
 * - A head-to-waist photo: only what is worn above the waist.
 * - A one-piece replaces both.
 * Outerwear stands in for the top only when the outfit has no top; footwear
 * and accessories are never rendered.
 */
function piecesToRender(outfit: GarmentRow[], fullLength: boolean): GarmentRow[] {
  const find = (category: GarmentRow["category"]) => outfit.find((g) => g.category === category);
  const onePiece = find("one_piece");
  if (onePiece) return [onePiece];
  const upper = find("top") ?? find("outerwear");
  const bottom = fullLength ? find("bottom") : undefined;
  return [upper, bottom].filter((g): g is GarmentRow => Boolean(g));
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Runs the try-on (call 4) and records the outcome on the job row. */
async function runJob(job: TryOnRow, personPath: string, pieces: GarmentRow[]) {
  const db = createAdminClient();
  try {
    const [person, ...images] = await Promise.all([
      downloadImage(personPath),
      ...pieces.map((g) => downloadImage(g.image_path)),
    ]);
    const result = await generateTryOn(
      person,
      pieces.map((g, i) => ({ image: images[i], category: g.category, description: g.attributes.description })),
    );
    const { image } = result;
    const ext = image.type === "image/png" ? "png" : image.type === "image/jpeg" ? "jpg" : "webp";
    const path = `${job.user_id}/tryon/${job.id}.${ext}`;
    await uploadImage(path, await image.arrayBuffer(), image.type || "image/webp");
    must(
      await db
        .from("tryon_images")
        .update({
          status: "ready",
          image_path: path,
          provider: result.provider,
          // A fallback provider may have rendered fewer pieces than asked for.
          garment_ids: pieces.slice(0, result.rendered).map((g) => g.id),
        } as never)
        .eq("id", job.id)
        .eq("user_id", job.user_id),
    );
    await recordUsage(job.user_id, "tryon"); // only successful images count
  } catch (err) {
    console.error("[tryon] job failed", err);
    const message = err instanceof TryOnError ? err.message : "The image could not be generated. Please try again.";
    await db
      .from("tryon_images")
      .update({ status: "failed", error: message } as never)
      .eq("id", job.id)
      .eq("user_id", job.user_id);
  }
}

/**
 * "See it on me": starts an async job that renders the outfit on the user's
 * photo. Poll GET /api/tryon/:id for the result.
 */
export const POST = route<IdContext>(async (req, user, ctx) => {
  const id = await idParam(ctx);
  const { rank } = await jsonBody(req, TryOnRequestSchema);

  const rec = await getRecommendationRow(user.id, id);
  const outfit = rec?.result.outfits.find((o) => o.rank === rank);
  if (!rec || !outfit) throw new ApiError(404, "That outfit no longer exists.");

  const profile = await getProfileRow(user.id);
  if (!profile?.photo_path) throw new ApiError(409, "Add your photo in Settings to see outfits on you.");
  if (photoTooCloseForTryOn(profile.style_profile)) throw new ApiError(409, TRYON_PHOTO_HINT);

  const fullLength = profile.style_profile?.photo_framing === "full_body" && tryOnSupportsLowerBody();
  const garments = (await listGarmentRows(user.id)).filter((g) => outfit.item_ids.includes(g.id));
  const pieces = piecesToRender(garments, fullLength);
  if (pieces.length === 0) throw new ApiError(409, "This outfit's clothes are no longer in your wardrobe.");
  const pieceIds = pieces.map((g) => g.id);

  const db = createAdminClient();

  // Reuse an image already made (or being made) for this photo and these garments.
  // Try-on rows are cleared whenever the profile photo changes.
  const recent = must(
    await db
      .from("tryon_images")
      .select("*")
      .eq("user_id", user.id)
      .in("status", ["ready", "processing"])
      .order("created_at", { ascending: false })
      .limit(60),
  ) as unknown as TryOnRow[];
  const reusable = recent.find(
    (t) =>
      sameSet(t.garment_ids, pieceIds) &&
      (t.status === "ready" || Date.now() - Date.parse(t.created_at) < TRYON_TIMEOUT_MS),
  );
  if (reusable) {
    if (reusable.status === "processing") {
      if (reusable.recommendation_id === id && reusable.rank === rank) {
        const [tryon] = await tryOnDTOs([reusable]);
        return { tryon };
      }
      throw new ApiError(409, "An image of these clothes is already being generated. Give it a minute.");
    }
    // Attach a copy of the finished image to this outfit card: no new generation, no charge.
    const copy = must(
      await db
        .from("tryon_images")
        .insert({
          user_id: user.id,
          recommendation_id: id,
          rank,
          garment_ids: reusable.garment_ids,
          image_path: reusable.image_path,
          provider: reusable.provider,
          status: "ready",
        } as never)
        .select("*")
        .single(),
    ) as unknown as TryOnRow;
    const [tryon] = await tryOnDTOs([copy]);
    return { tryon };
  }

  if (!tryOnEnabled()) throw new ApiError(503, "Try-on images are switched off.");
  const used = await usedToday(user.id, "tryon");
  if (used >= LIMITS.tryonsPerDay) {
    throw new ApiError(429, `You have used today's ${LIMITS.tryonsPerDay} try-on images. Come back tomorrow.`);
  }

  const job = must(
    await db
      .from("tryon_images")
      .insert({
        user_id: user.id,
        recommendation_id: id,
        rank,
        garment_ids: pieceIds,
        status: "processing",
      } as never)
      .select("*")
      .single(),
  ) as unknown as TryOnRow;

  const personPath = profile.photo_path;
  after(() => runJob(job, personPath, pieces));

  const [tryon] = await tryOnDTOs([job]);
  return { tryon };
});
