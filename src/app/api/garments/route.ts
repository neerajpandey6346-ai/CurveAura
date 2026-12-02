import { randomUUID } from "node:crypto";
import { ApiError, must, route } from "@/lib/api";
import { LIMITS } from "@/lib/constants";
import { cleanGarmentPhoto } from "@/lib/cutout";
import { cleanPathFor } from "@/lib/photo-paths";
import { garmentDTOs, getProfileRow, listGarmentRows, type GarmentRow } from "@/lib/data";
import { LlmError, tagGarment } from "@/lib/llm";
import { readImageField, removeFiles, uploadImage } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/server";
import { recordUsage } from "@/lib/usage";

export const maxDuration = 60;

export const GET = route(async (_req, user) => ({
  garments: await garmentDTOs(await listGarmentRows(user.id), user.id),
}));

/**
 * Adds ONE garment: store the photo, tag it (call 2), save the tags.
 * The browser sends a batch as several of these requests in parallel, which
 * gives per-card progress and keeps each request short.
 */
export const POST = route(async (req, user) => {
  const profile = await getProfileRow(user.id);
  if (!profile?.consent_at) throw new ApiError(403, "Please accept the photo consent first.");

  const db = createAdminClient();
  const { count } = await db.from("garments").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  if ((count ?? 0) >= LIMITS.garmentsPerAccount) {
    throw new ApiError(409, `Your wardrobe is full (${LIMITS.garmentsPerAccount} items). Delete some to add more.`);
  }

  const form = await req.formData().catch(() => {
    throw new ApiError(400, "Invalid upload.");
  });
  const image = await readImageField(form, "photo");

  // Tagging (AI) and background removal (local model) run side by side.
  const cleaning = cleanGarmentPhoto(image.bytes);
  let tag;
  try {
    tag = await tagGarment({ mime: image.mime, base64: image.bytes.toString("base64") });
  } catch (err) {
    if (err instanceof LlmError) throw new ApiError(err.unavailable ? 503 : 502, err.message);
    throw err;
  }
  // A rejected photo is never stored.
  if (!tag.valid) throw new ApiError(422, tag.reason);

  const id = randomUUID();
  const original = `${user.id}/garments/${id}.${image.ext}`;
  const cleaned = await cleaning;
  // The original is always kept, so the user can switch back if the cut-out is poor.
  await uploadImage(original, image.bytes, image.mime);
  if (cleaned) await uploadImage(cleanPathFor(original), cleaned, "image/jpeg");
  const path = cleaned ? cleanPathFor(original) : original;
  const inserted = await db
    .from("garments")
    .insert({
      id,
      user_id: user.id,
      image_path: path,
      category: tag.category,
      attributes: tag.attributes,
      status: "ready",
    } as never)
    .select("*")
    .single();
  if (inserted.error) {
    await removeFiles([original, cleanPathFor(original)]).catch(() => {});
    must(inserted);
  }
  await recordUsage(user.id, "tag");

  const [garment] = await garmentDTOs([inserted.data as unknown as GarmentRow], user.id);
  return { garment };
});
