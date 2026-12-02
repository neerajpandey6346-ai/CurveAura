import { z } from "zod";
import {
  BUILDS,
  CATEGORIES,
  CONTRASTS,
  DEPTHS,
  FITS,
  FRAMINGS,
  LIMITS,
  OCCASIONS,
  PATTERNS,
  SEASONS,
  UNDERTONES,
} from "./constants";

const shortText = z.string().trim().min(1).max(200);
const tagList = (max: number) => z.array(z.string().trim().min(1).max(60)).max(max);

/* ---------- Style profile (call 1) ---------- */

export const StyleProfileSchema = z.object({
  skin_undertone: z.enum(UNDERTONES),
  skin_depth: z.enum(DEPTHS),
  hair_color: shortText,
  contrast: z.enum(CONTRASTS),
  build: z.enum(BUILDS),
  palette_best: tagList(12),
  palette_avoid: tagList(8),
  notes: z.string().trim().max(400),
  /** Absent on profiles analysed before this field existed. */
  photo_framing: z.enum(FRAMINGS).optional(),
});
export type StyleProfile = z.infer<typeof StyleProfileSchema>;

/** What the model returns: a verdict, plus the profile when the photo is usable. */
export const ProfileAnalysisWire = StyleProfileSchema.partial().extend({
  valid: z.boolean(),
  reject_reason: z.string().nullable().optional(),
});

/** The shape the model is ASKED for: every field required, so none are skipped. */
export const ProfileAnalysisAsk = StyleProfileSchema.extend({
  photo_framing: z.enum(FRAMINGS),
  valid: z.boolean(),
  reject_reason: z.string().nullable(),
});

export const PreferencesSchema = z.object({
  gender_presentation: z.string().trim().max(60).optional(),
  fit_preference: z.string().trim().max(60).optional(),
  styles_liked: tagList(10).optional(),
  styles_avoided: tagList(10).optional(),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const HeightSchema = z.coerce.number().int().min(LIMITS.heightMin).max(LIMITS.heightMax);

export const ProfilePatchSchema = z.object({
  height_cm: HeightSchema.optional(),
  style_profile: StyleProfileSchema.optional(),
  preferences: PreferencesSchema.optional(),
});

/* ---------- Garment attributes (call 2) ---------- */

export const GarmentAttributesSchema = z.object({
  subtype: shortText,
  primary_color: shortText,
  secondary_colors: tagList(6),
  pattern: z.enum(PATTERNS),
  fabric: shortText,
  fit: z.enum(FITS),
  formality: z.coerce.number().int().min(1).max(5),
  seasons: z.array(z.enum(SEASONS)).max(5),
  style_tags: tagList(5),
  description: z.string().trim().min(1).max(300),
});
export type GarmentAttributes = z.infer<typeof GarmentAttributesSchema>;

export const GarmentTagSchema = GarmentAttributesSchema.extend({ category: z.enum(CATEGORIES) });

export const GarmentTagWire = GarmentTagSchema.partial().extend({
  valid: z.boolean(),
  reject_reason: z.string().nullable().optional(),
});

/** The shape the model is ASKED for: every field required, so none are skipped. */
export const GarmentTagAsk = GarmentTagSchema.extend({
  valid: z.boolean(),
  reject_reason: z.string().nullable(),
});

export const GarmentPatchSchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  attributes: GarmentAttributesSchema.partial().optional(),
});

/* ---------- Outfit recommendation (call 3) ---------- */

export const OutfitSchema = z.object({
  rank: z.coerce.number().int(),
  item_ids: z.array(z.string()).min(1).max(8),
  score: z.coerce.number().min(0).max(100),
  verdict: z.string().trim().min(1).max(200),
  reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(4),
  tip: z.string().trim().min(1).max(300),
});
export type Outfit = z.infer<typeof OutfitSchema>;

export const RecommendationWire = z.object({
  outfits: z.array(OutfitSchema).max(3),
  wardrobe_gap: z.string().nullable().optional(),
});
export type RecommendationResult = z.infer<typeof RecommendationWire>;

export const RecommendRequestSchema = z.object({
  occasion: z.enum(OCCASIONS).optional(),
  weather: z.string().trim().max(80).optional(),
  must_include: z.string().uuid().optional(),
  exclude: z.array(z.string().uuid()).max(50).optional(),
  /** "Show me different ones": reuse this recommendation's request and avoid its outfits. */
  different_from: z.string().uuid().optional(),
});

export const ManualOutfitSchema = z.object({ item_ids: z.array(z.string().uuid()).min(1).max(6) });

export const FeedbackSchema = z.object({
  rank: z.number().int().min(1).max(3),
  action: z.enum(["like", "dislike", "save", "worn"]),
  reason: z.string().trim().max(200).optional(),
});

export const TryOnRequestSchema = z.object({ rank: z.number().int().min(1).max(3) });

/* ---------- Row shapes returned by the API ---------- */

export type GarmentDTO = {
  id: string;
  category: (typeof CATEGORIES)[number];
  attributes: GarmentAttributes;
  user_edited: boolean;
  url: string | null;
  /** "clean" = background removed, white, centred. "original" = as uploaded. */
  photo: "clean" | "original";
  created_at: string;
  /** Times an outfit containing this garment was marked "I wore this" (when requested). */
  worn_count?: number;
};

export type FeedbackDTO = { rank: number; action: "like" | "dislike" | "save" | "worn"; reason: string | null };

export type TryOnDTO = {
  id: string;
  rank: number | null;
  status: "processing" | "ready" | "failed";
  /** The garments this image shows the person wearing. */
  garment_ids: string[];
  url: string | null;
  error: string | null;
};

export type RecommendationDTO = {
  id: string;
  occasion: string;
  weather: string | null;
  created_at: string;
  /** True for an outfit the user built in Mix & match rather than one the stylist chose. */
  manual: boolean;
  result: RecommendationResult;
  feedback: FeedbackDTO[];
  tryons: TryOnDTO[];
};

export type ProfileDTO = {
  email: string | null;
  consent_at: string | null;
  height_cm: number | null;
  style_profile: StyleProfile | null;
  preferences: Preferences;
  photo_url: string | null;
};

/** A close-up selfie has no torso to dress, so previews made from it look wrong. */
export const photoTooCloseForTryOn = (profile: StyleProfile | null | undefined) =>
  profile?.photo_framing === "close_up";

export const TRYON_PHOTO_HINT =
  "Your photo is a close-up, so previews cannot be made from it. Replace it in Settings with a full-length photo (head to feet) to see whole outfits, or a head-to-waist photo to see tops.";
