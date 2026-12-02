import { jsonBody, must, route } from "@/lib/api";
import { getProfileRow, profileDTO } from "@/lib/data";
import { ProfilePatchSchema } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/server";

export const GET = route(async (_req, user) => ({ profile: await profileDTO(user.id, user.email ?? null) }));

/** Saves the user's corrections to the style profile, height and preferences. */
export const PATCH = route(async (req, user) => {
  const patch = await jsonBody(req, ProfilePatchSchema);
  const existing = await getProfileRow(user.id);
  must(
    await createAdminClient()
      .from("profiles")
      .upsert({
        user_id: user.id,
        ...(patch.height_cm !== undefined ? { height_cm: patch.height_cm } : {}),
        ...(patch.style_profile ? { style_profile: patch.style_profile } : {}),
        ...(patch.preferences ? { preferences: { ...(existing?.preferences ?? {}), ...patch.preferences } } : {}),
      } as never),
  );
  return { profile: await profileDTO(user.id, user.email ?? null) };
});
