import { ApiError, idParam, must, route, type IdContext } from "@/lib/api";
import { tryOnDTOs, type TryOnRow } from "@/lib/data";
import { createAdminClient } from "@/lib/supabase/server";

/** Status of a try-on job, with a signed image URL once it is ready. */
export const GET = route<IdContext>(async (_req, user, ctx) => {
  const id = await idParam(ctx);
  const row = must(
    await createAdminClient().from("tryon_images").select("*").eq("user_id", user.id).eq("id", id).maybeSingle(),
  ) as unknown as TryOnRow | null;
  if (!row) throw new ApiError(404, "That image no longer exists.");
  const [tryon] = await tryOnDTOs([row]);
  return { tryon };
});
