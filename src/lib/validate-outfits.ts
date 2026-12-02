import type { Category } from "./constants";
import type { Outfit } from "./schemas";

export type WardrobeItem = { id: string; category: Category };

export type OutfitRules = {
  mustInclude?: string;
  exclude?: string[];
  /** Outfits already shown; each is a list of garment ids. */
  previous?: string[][];
};

/**
 * Identity of an outfit for "no repeats": its top + bottom pair, or its
 * one-piece. Layers and accessories do not make an outfit different.
 */
export function coreKey(itemIds: string[], wardrobe: Map<string, Category>): string {
  return itemIds
    .filter((id) => ["top", "bottom", "one_piece"].includes(wardrobe.get(id) ?? ""))
    .sort()
    .join("+");
}

/** Returns the rule violations of one outfit (empty when it is valid). */
export function outfitErrors(outfit: Outfit, wardrobe: Map<string, Category>, rules: OutfitRules): string[] {
  const errors: string[] = [];
  const ids = outfit.item_ids;

  const unknown = ids.filter((id) => !wardrobe.has(id));
  if (unknown.length) {
    errors.push(`uses ids that are not in the wardrobe: ${unknown.join(", ")}`);
    return errors;
  }
  if (new Set(ids).size !== ids.length) errors.push("lists the same garment twice");

  const count = (c: Category) => ids.filter((id) => wardrobe.get(id) === c).length;
  const tops = count("top");
  const bottoms = count("bottom");
  const onePieces = count("one_piece");
  const separates = tops === 1 && bottoms === 1 && onePieces === 0;
  const dress = onePieces === 1 && tops === 0 && bottoms === 0;
  if (!separates && !dress) {
    errors.push("must have exactly one top and one bottom, or exactly one one_piece");
  }
  if (count("outerwear") > 1) errors.push("has more than one outerwear");
  if (count("footwear") > 1) errors.push("has more than one footwear");
  if (count("accessory") > 2) errors.push("has more than two accessories");

  if (rules.mustInclude && !ids.includes(rules.mustInclude)) {
    errors.push(`does not contain the must-include garment ${rules.mustInclude}`);
  }
  const excluded = ids.filter((id) => rules.exclude?.includes(id));
  if (excluded.length) errors.push(`uses excluded garments: ${excluded.join(", ")}`);

  const key = coreKey(ids, wardrobe);
  if (rules.previous?.some((prev) => coreKey(prev, wardrobe) === key)) {
    errors.push("repeats a combination that was already shown");
  }
  return errors;
}

/**
 * Checks every outfit against the wardrobe and the request. Valid outfits are
 * returned re-ranked 1..n; `errors` describes everything that was dropped.
 */
export function validateOutfits(outfits: Outfit[], items: WardrobeItem[], rules: OutfitRules = {}) {
  const wardrobe = new Map(items.map((g) => [g.id, g.category]));
  const valid: Outfit[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const [i, outfit] of [...outfits].sort((a, b) => a.rank - b.rank).entries()) {
    const problems = outfitErrors(outfit, wardrobe, rules);
    const key = coreKey(outfit.item_ids, wardrobe);
    if (problems.length === 0 && seen.has(key)) {
      problems.push("shares its top and bottom pair with another outfit in this answer");
    }
    if (problems.length) {
      errors.push(`Outfit ${i + 1} ${problems.join("; ")}.`);
      continue;
    }
    seen.add(key);
    valid.push({ ...outfit, rank: valid.length + 1, score: Math.round(outfit.score) });
  }
  return { valid, errors };
}

/** True when at least one legal outfit can be built from the wardrobe. */
export function canBuildOutfit(items: WardrobeItem[]) {
  const has = (c: Category) => items.some((g) => g.category === c);
  return (has("top") && has("bottom")) || has("one_piece");
}
