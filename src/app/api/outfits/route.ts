import { ApiError, jsonBody, must, route } from "@/lib/api";
import { getProfileRow, listGarmentRows } from "@/lib/data";
import { ManualOutfitSchema } from "@/lib/schemas";
import { scoreOutfit } from "@/lib/score";
import { createAdminClient } from "@/lib/supabase/server";
import { validateOutfits } from "@/lib/validate-outfits";

/**
 * Saves an outfit the user built in Mix & match. It is scored by the rule
 * engine (no AI call, so it does not use the daily request allowance) and
 * stored like a suggestion, so feedback and try-on work on it unchanged.
 */
export const POST = route(async (req, user) => {
  const { item_ids } = await jsonBody(req, ManualOutfitSchema);
  const [profile, wardrobe] = await Promise.all([getProfileRow(user.id), listGarmentRows(user.id)]);

  const chosen = item_ids.map((id) => wardrobe.find((g) => g.id === id));
  if (chosen.some((g) => !g)) throw new ApiError(400, "One of those items is no longer in your wardrobe.");
  const garments = chosen.filter((g) => g !== undefined);

  const score = scoreOutfit(garments, profile?.style_profile ?? null);
  const { valid, errors } = validateOutfits(
    [
      {
        rank: 1,
        item_ids,
        score: score.total,
        verdict: score.verdict,
        // The weakest point is shown as the tip, so it is not repeated as a reason.
        reasons: score.parts.map((p) => p.note).filter((note) => note !== score.tip),
        tip: score.tip,
      },
    ],
    wardrobe.map((g) => ({ id: g.id, category: g.category })),
  );
  if (valid.length === 0) {
    throw new ApiError(400, errors[0]?.replace(/^Outfit 1 /, "An outfit ") ?? "That is not a complete outfit.");
  }

  const row = must(
    await createAdminClient()
      .from("recommendations")
      .insert({
        user_id: user.id,
        occasion: "my mix",
        constraints: {},
        result: { outfits: valid, wardrobe_gap: null },
        model: "manual",
      } as never)
      .select("id")
      .single(),
  ) as unknown as { id: string };
  return { id: row.id };
});
