import { ApiError, idParam, jsonBody, must, route, type IdContext } from "@/lib/api";
import { cleanPathFor, originalPathOf } from "@/lib/photo-paths";
import { garmentDTOs, type GarmentRow } from "@/lib/data";
import { GarmentPatchSchema } from "@/lib/schemas";
import { removeFiles } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/server";

async function findGarment(userId: string, id: string) {
  const row = must(
    await createAdminClient().from("garments").select("*").eq("user_id", userId).eq("id", id).maybeSingle(),
  ) as unknown as GarmentRow | null;
  if (!row) throw new ApiError(404, "That item no longer exists.");
  return row;
}

/** Saves the user's corrections to a garment's tags. */
export const PATCH = route<IdContext>(async (req, user, ctx) => {
  const id = await idParam(ctx);
  const patch = await jsonBody(req, GarmentPatchSchema);
  const row = await findGarment(user.id, id);
  const updated = must(
    await createAdminClient()
      .from("garments")
      .update({
        category: patch.category ?? row.category,
        attributes: { ...row.attributes, ...(patch.attributes ?? {}) },
        user_edited: true,
      } as never)
      .eq("user_id", user.id)
      .eq("id", id)
      .select("*")
      .single(),
  ) as unknown as GarmentRow;
  const [garment] = await garmentDTOs([updated], user.id);
  return { garment };
});

export const DELETE = route<IdContext>(async (_req, user, ctx) => {
  const id = await idParam(ctx);
  const row = await findGarment(user.id, id);
  must(await createAdminClient().from("garments").delete().eq("user_id", user.id).eq("id", id));
  const original = originalPathOf(row.image_path);
  await removeFiles([original, cleanPathFor(original)]);
  return { ok: true };
});
