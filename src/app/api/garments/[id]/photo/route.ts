import { z } from "zod";
import { ApiError, idParam, jsonBody, must, route, type IdContext } from "@/lib/api";
import { cleanGarmentPhoto, cleanPhotoEnabled } from "@/lib/cutout";
import { cleanPathFor, isCleanPath, originalPathOf } from "@/lib/photo-paths";
import { garmentDTOs, type GarmentRow } from "@/lib/data";
import { downloadImage, fileExists, uploadImage } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const Body = z.object({ mode: z.enum(["clean", "original"]) });

/**
 * Switches a garment between its cleaned photo (white background, centred)
 * and the photo as it was uploaded. The cleaned copy is made on first request
 * and both files are kept, so switching back and forth is instant after that.
 */
export const POST = route<IdContext>(async (req, user, ctx) => {
  const id = await idParam(ctx);
  const { mode } = await jsonBody(req, Body);
  const db = createAdminClient();
  const row = must(
    await db.from("garments").select("*").eq("user_id", user.id).eq("id", id).maybeSingle(),
  ) as unknown as GarmentRow | null;
  if (!row) throw new ApiError(404, "That item no longer exists.");

  const original = originalPathOf(row.image_path);
  let target = original;
  if (mode === "clean") {
    if (!cleanPhotoEnabled()) throw new ApiError(503, "Photo clean-up is switched off.");
    target = cleanPathFor(original);
    // Made before (and switched away from)? Then it is still in storage: reuse it.
    if (!isCleanPath(row.image_path) && !(await fileExists(target))) {
      const photo = Buffer.from(await (await downloadImage(original)).arrayBuffer());
      const cleaned = await cleanGarmentPhoto(photo);
      if (!cleaned) {
        throw new ApiError(422, "We could not separate this item from its background. The original photo is kept.");
      }
      await uploadImage(target, cleaned, "image/jpeg");
    }
  }

  const updated = must(
    await db.from("garments").update({ image_path: target } as never).eq("user_id", user.id).eq("id", id).select("*").single(),
  ) as unknown as GarmentRow;
  const [garment] = await garmentDTOs([updated], user.id);
  return { garment };
});
