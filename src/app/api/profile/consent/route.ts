import { z } from "zod";
import { ApiError, jsonBody, must, route } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

const Body = z.object({ accepted: z.boolean(), adult: z.boolean() });

/** Records consent to photo processing. Required before any upload. */
export const POST = route(async (req, user) => {
  const body = await jsonBody(req, Body);
  if (!body.accepted || !body.adult) {
    throw new ApiError(400, "You need to accept both statements to continue.");
  }
  must(
    await createAdminClient()
      .from("profiles")
      .upsert({ user_id: user.id, consent_at: new Date().toISOString() } as never),
  );
  return { ok: true };
});
