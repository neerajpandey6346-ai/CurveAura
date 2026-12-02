import { ApiError, idParam, jsonBody, must, route, type IdContext } from "@/lib/api";
import { getRecommendationRow, type FeedbackRow } from "@/lib/data";
import { FeedbackSchema } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Records a reaction to one outfit. Like and dislike replace each other;
 * every action toggles off when sent a second time.
 */
export const POST = route<IdContext>(async (req, user, ctx) => {
  const id = await idParam(ctx);
  const body = await jsonBody(req, FeedbackSchema);
  const rec = await getRecommendationRow(user.id, id);
  const outfit = rec?.result.outfits.find((o) => o.rank === body.rank);
  if (!rec || !outfit) throw new ApiError(404, "That outfit no longer exists.");

  const db = createAdminClient();
  const existing = must(
    await db.from("outfit_feedback").select("*").eq("user_id", user.id).eq("recommendation_id", id).eq("rank", body.rank),
  ) as unknown as FeedbackRow[];

  const group = body.action === "like" || body.action === "dislike" ? ["like", "dislike"] : [body.action];
  const toRemove = existing.filter((f) => group.includes(f.action));
  const wasOn = toRemove.some((f) => f.action === body.action);
  if (toRemove.length) {
    must(
      await db
        .from("outfit_feedback")
        .delete()
        .eq("user_id", user.id)
        .in(
          "id",
          toRemove.map((f) => f.id),
        ),
    );
  }
  if (!wasOn) {
    must(
      await db.from("outfit_feedback").insert({
        user_id: user.id,
        recommendation_id: id,
        rank: body.rank,
        item_ids: outfit.item_ids,
        action: body.action,
        reason: body.action === "dislike" ? (body.reason ?? null) : null,
      } as never),
    );
  }

  const rows = must(
    await db.from("outfit_feedback").select("*").eq("user_id", user.id).eq("recommendation_id", id),
  ) as unknown as FeedbackRow[];
  return { feedback: rows.map((f) => ({ rank: f.rank, action: f.action, reason: f.reason })) };
});
