import { route } from "@/lib/api";
import { removeAllUserFiles } from "@/lib/storage";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";

/**
 * Deletes the account: every stored file first, then the auth user. All
 * tables reference auth.users with ON DELETE CASCADE, so the rows go with it.
 */
export const DELETE = route(async (_req, user) => {
  await removeAllUserFiles(user.id);
  const { error } = await createAdminClient().auth.admin.deleteUser(user.id);
  if (error) throw new Error(`Could not delete the account: ${error.message}`);
  const session = await createSessionClient();
  await session.auth.signOut().catch(() => {});
  return { ok: true };
});
