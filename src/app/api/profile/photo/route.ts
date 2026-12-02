import { ApiError, must, route } from "@/lib/api";
import { clearTryOns, getProfileRow, profileDTO } from "@/lib/data";
import { analyzeProfilePhoto, LlmError } from "@/lib/llm";
import { HeightSchema } from "@/lib/schemas";
import { readImageField, removeFiles, uploadImage } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/** Stores the upper-half photo and height, and runs the profile analysis (call 1). */
export const POST = route(async (req, user) => {
  const existing = await getProfileRow(user.id);
  if (!existing?.consent_at) throw new ApiError(403, "Please accept the photo consent first.");

  const form = await req.formData().catch(() => {
    throw new ApiError(400, "Invalid upload.");
  });
  const height = HeightSchema.safeParse(form.get("height_cm"));
  if (!height.success) throw new ApiError(400, "Enter your height between 120 and 220 cm.");
  const image = await readImageField(form, "photo");

  let analysis;
  try {
    analysis = await analyzeProfilePhoto({ mime: image.mime, base64: image.bytes.toString("base64") });
  } catch (err) {
    if (err instanceof LlmError) throw new ApiError(err.unavailable ? 503 : 502, err.message);
    throw err;
  }
  // A rejected photo is never stored.
  if (!analysis.valid) throw new ApiError(422, analysis.reason);

  const path = `${user.id}/profile/photo-${Date.now()}.${image.ext}`;
  await uploadImage(path, image.bytes, image.mime);
  must(
    await createAdminClient()
      .from("profiles")
      .update({ photo_path: path, height_cm: height.data, style_profile: analysis.profile } as never)
      .eq("user_id", user.id),
  );
  // Old try-on images show the old photo, so they go with it.
  if (existing.photo_path) await removeFiles([existing.photo_path]);
  await clearTryOns(user.id);

  return { profile: await profileDTO(user.id, user.email ?? null) };
});

/** Deletes the stored photo. The style profile (text) is kept. */
export const DELETE = route(async (_req, user) => {
  const existing = await getProfileRow(user.id);
  if (existing?.photo_path) {
    await removeFiles([existing.photo_path]);
    must(
      await createAdminClient()
        .from("profiles")
        .update({ photo_path: null } as never)
        .eq("user_id", user.id),
    );
    await clearTryOns(user.id);
  }
  return { profile: await profileDTO(user.id, user.email ?? null) };
});
