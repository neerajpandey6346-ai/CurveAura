import "server-only";
import type { Category } from "../constants";
import {
  GarmentTagAsk,
  GarmentTagSchema,
  GarmentTagWire,
  ProfileAnalysisAsk,
  ProfileAnalysisWire,
  RecommendationWire,
  StyleProfileSchema,
  type GarmentAttributes,
  type Outfit,
  type StyleProfile,
} from "../schemas";
import { validateOutfits, type OutfitRules } from "../validate-outfits";
import { GARMENT_PROMPT, PROFILE_PROMPT, STYLIST_SYSTEM, stylistUserPrompt, type StylistInput } from "./prompts";
import { generateJson, LlmError, type LlmImage } from "./providers";

export { LlmError } from "./providers";

export type Rejected = { valid: false; reason: string };

/** Call 1: reads colouring and build from the upper-half photo. */
export async function analyzeProfilePhoto(
  image: LlmImage,
): Promise<{ valid: true; profile: StyleProfile } | Rejected> {
  const { data } = await generateJson(
    ProfileAnalysisWire,
    { system: PROFILE_PROMPT, text: "Analyse this photo.", images: [image] },
    ProfileAnalysisAsk,
  );
  if (!data.valid) {
    return { valid: false, reason: data.reject_reason || "We could not use that photo. Please try another one." };
  }
  const profile = StyleProfileSchema.safeParse(data);
  if (!profile.success) {
    console.error("[llm] profile analysis incomplete:", JSON.stringify(profile.error.issues));
    throw new LlmError("The AI gave an incomplete analysis. Please try again.");
  }
  return { valid: true, profile: profile.data };
}

/** Call 2: tags one garment photo. */
export async function tagGarment(
  image: LlmImage,
): Promise<{ valid: true; category: Category; attributes: GarmentAttributes } | Rejected> {
  const { data } = await generateJson(
    GarmentTagWire,
    { system: GARMENT_PROMPT, text: "Catalogue this item.", images: [image] },
    GarmentTagAsk,
  );
  if (!data.valid) {
    return { valid: false, reason: data.reject_reason || "That photo does not look like a single item of clothing." };
  }
  const tag = GarmentTagSchema.safeParse(data);
  if (!tag.success) {
    console.error("[llm] garment tag incomplete:", JSON.stringify(tag.error.issues), JSON.stringify(data));
    throw new LlmError("The AI could not describe that item. Please try again.");
  }
  const { category, ...attributes } = tag.data;
  return { valid: true, category, attributes };
}

export type WardrobeEntry = { id: string; category: Category; attributes: GarmentAttributes };

export type RecommendInput = Omit<StylistInput, "wardrobe" | "corrections" | "mustInclude" | "exclude" | "previous"> & {
  wardrobe: WardrobeEntry[];
  rules: OutfitRules;
};

/**
 * Call 3: picks outfits from the tagged wardrobe (text only), then enforces
 * the outfit rules on the answer. One corrective retry; after that, anything
 * still invalid is dropped so an invalid outfit is never shown.
 *
 * Garments are shown to the model under short ids (g1, g2, ...), which are
 * cheaper and harder to mistype than UUIDs, and mapped back afterwards.
 */
export async function recommendOutfits(
  input: RecommendInput,
): Promise<{ outfits: Outfit[]; wardrobe_gap: string | null; model: string }> {
  const toShort = new Map(input.wardrobe.map((g, i) => [g.id, `g${i + 1}`]));
  const toReal = new Map([...toShort].map(([real, short]) => [short, real]));
  const short = (id: string) => toShort.get(id) ?? id;

  const base: StylistInput = {
    ...input,
    wardrobe: input.wardrobe.map((g) => ({ id: short(g.id), category: g.category, ...g.attributes })),
    mustInclude: input.rules.mustInclude ? short(input.rules.mustInclude) : null,
    exclude: (input.rules.exclude ?? []).map(short),
    previous: (input.rules.previous ?? []).map((ids) => ids.filter((id) => toShort.has(id)).map(short)),
  };
  const items = input.wardrobe.map((g) => ({ id: g.id, category: g.category }));

  let corrections: string[] | undefined;
  let best: { outfits: Outfit[]; wardrobe_gap: string | null; model: string } | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, model } = await generateJson(RecommendationWire, {
      system: STYLIST_SYSTEM,
      text: stylistUserPrompt({ ...base, corrections }),
    });
    const outfits = data.outfits.map((o) => ({
      ...o,
      item_ids: o.item_ids.map((id) => toReal.get(id.trim()) ?? id),
    }));
    const { valid, errors } = validateOutfits(outfits, items, input.rules);
    if (!best || valid.length > best.outfits.length) {
      best = { outfits: valid, wardrobe_gap: data.wardrobe_gap ?? null, model };
    }
    if (errors.length === 0) break;
    corrections = errors.map((e) => e.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => short(id)));
  }

  if (!best || (best.outfits.length === 0 && !best.wardrobe_gap)) {
    throw new LlmError("The stylist could not build a valid outfit from your wardrobe this time. Please try again.");
  }
  return best;
}
