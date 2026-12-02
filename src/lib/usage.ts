import "server-only";
import { must } from "./api";
import { createAdminClient } from "./supabase/server";

type Kind = "outfit" | "tag" | "tryon";
const COLUMN: Record<Kind, string> = {
  outfit: "outfit_requests",
  tag: "tag_requests",
  tryon: "tryon_requests",
};

const today = () => new Date().toISOString().slice(0, 10);

/** How many successful requests of this kind the user has made today (UTC). */
export async function usedToday(userId: string, kind: Kind): Promise<number> {
  const row = must(
    await createAdminClient().from("usage").select("*").eq("user_id", userId).eq("date", today()).maybeSingle(),
  ) as Record<string, number> | null;
  return row?.[COLUMN[kind]] ?? 0;
}

/** Call only after a request succeeds, so failures never count against the limit. */
export async function recordUsage(userId: string, kind: Kind) {
  const { error } = await createAdminClient().rpc("increment_usage", { p_user: userId, p_kind: kind } as never);
  if (error) console.error("[usage] could not record usage", error.message);
}
