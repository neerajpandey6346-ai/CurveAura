export const BUCKET = "user-media";

export const OCCASIONS = ["casual", "office", "party", "date", "wedding", "travel", "gym"] as const;
export type Occasion = (typeof OCCASIONS)[number];

export const CATEGORIES = ["top", "bottom", "one_piece", "outerwear", "footwear", "accessory"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  top: "Top",
  bottom: "Bottom",
  one_piece: "One-piece",
  outerwear: "Outerwear",
  footwear: "Footwear",
  accessory: "Accessory",
};

export const PATTERNS = ["solid", "striped", "checked", "floral", "printed", "textured"] as const;
export const FITS = ["slim", "regular", "relaxed", "oversized", "unknown"] as const;
export const SEASONS = ["summer", "monsoon", "autumn", "winter", "spring"] as const;
export const UNDERTONES = ["warm", "cool", "neutral", "olive"] as const;
export const DEPTHS = ["fair", "light", "medium", "tan", "deep"] as const;
export const CONTRASTS = ["low", "medium", "high"] as const;
export const BUILDS = ["slim", "average", "broad", "full"] as const;
/** How much of the person the profile photo shows. Try-on previews need the torso. */
export const FRAMINGS = ["close_up", "waist_up", "full_body"] as const;

export const FORMALITY_LABELS = ["", "Loungewear", "Casual", "Smart casual", "Business", "Formal"];

export const LIMITS = {
  garmentsPerAccount: 100,
  garmentsPerBatch: 10,
  outfitRequestsPerDay: 10,
  tryonsPerDay: 3,
  uploadBytes: 10 * 1024 * 1024,
  imageMaxEdge: 1568,
  signedUrlSeconds: 60 * 60,
  heightMin: 120,
  heightMax: 220,
} as const;
