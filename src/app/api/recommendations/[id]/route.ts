import { ApiError, idParam, route, type IdContext } from "@/lib/api";
import { LIMITS } from "@/lib/constants";
import { garmentDTOs, getProfileRow, getRecommendationRow, listGarmentRows, recommendationDTOs } from "@/lib/data";
import { photoTooCloseForTryOn } from "@/lib/schemas";
import { usedToday } from "@/lib/usage";

/** One suggestion with its outfits, the garments they use, feedback and try-on images. */
export const GET = route<IdContext>(async (_req, user, ctx) => {
  const id = await idParam(ctx);
  const row = await getRecommendationRow(user.id, id);
  if (!row) throw new ApiError(404, "That suggestion no longer exists.");

  const used = new Set(row.result.outfits.flatMap((o) => o.item_ids));
  const [[recommendation], garments, profile, outfitsUsed, tryonsUsed] = await Promise.all([
    recommendationDTOs(user.id, [row]),
    listGarmentRows(user.id).then((rows) => garmentDTOs(rows.filter((g) => used.has(g.id)))),
    getProfileRow(user.id),
    usedToday(user.id, "outfit"),
    usedToday(user.id, "tryon"),
  ]);
  return {
    recommendation,
    garments,
    has_photo: Boolean(profile?.photo_path),
    photo_too_close: photoTooCloseForTryOn(profile?.style_profile),
    remaining_today: Math.max(0, LIMITS.outfitRequestsPerDay - outfitsUsed),
    tryons_remaining_today: Math.max(0, LIMITS.tryonsPerDay - tryonsUsed),
  };
});
