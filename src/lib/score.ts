import type { Category } from "./constants";
// The explicit extension lets Node run this file directly in the unit tests.
import { hueDistance, parseColor } from "./colors.ts";
import type { GarmentAttributes, StyleProfile } from "./schemas";

/**
 * Instant, rule-based outfit score for the Mix & match builder. It applies the
 * same criteria the AI stylist is told to use (colour harmony, formality,
 * pattern, the wearer's palette) so the two agree in spirit, and it needs no
 * AI call, so it can update on every tap.
 */

export type ScoredGarment = { category: Category; attributes: GarmentAttributes };

export type ScorePart = { label: string; points: number; max: number; note: string };

export type OutfitScore = {
  total: number;
  parts: ScorePart[];
  verdict: string;
  tip: string;
};

const BOLD = new Set(["striped", "checked", "floral", "printed"]);

function colourPart(garments: ScoredGarment[]): ScorePart {
  const max = 40;
  const colours = garments
    .filter((g) => g.category !== "accessory" && g.category !== "footwear")
    .map((g) => parseColor(g.attributes.primary_color));
  const accents = colours.filter((c) => !c.neutral);
  if (accents.length === 0) {
    return { label: "Colour", points: 32, max, note: "All neutrals: safe and easy. One accent colour would lift it." };
  }
  if (accents.length === 1) {
    return { label: "Colour", points: 38, max, note: "A neutral base with one accent colour: a classic balance." };
  }
  // Worst pair decides: one clash spoils the outfit.
  let worst = 40;
  let note = "";
  for (let i = 0; i < accents.length; i++) {
    for (let j = i + 1; j < accents.length; j++) {
      const d = hueDistance(accents[i].hue, accents[j].hue);
      const [points, text] =
        d <= 25
          ? [36, "Tonal shades of one colour family: cohesive."]
          : d <= 60
            ? [33, "Neighbouring colours that sit comfortably together."]
            : d >= 150
              ? [30, "Complementary colours: striking. Keep one of them muted."]
              : [17, "These two colours compete. Swap one for a neutral."];
      if (points < worst) [worst, note] = [points, text];
    }
  }
  return { label: "Colour", points: worst, max, note };
}

function formalityPart(garments: ScoredGarment[]): ScorePart {
  const max = 25;
  const levels = garments.filter((g) => g.category !== "accessory").map((g) => g.attributes.formality);
  const gap = Math.max(...levels) - Math.min(...levels);
  const [points, note] =
    gap === 0
      ? [25, "Every piece is at the same level of formality."]
      : gap === 1
        ? [21, "Formality levels are one step apart: intentional, not mismatched."]
        : gap === 2
          ? [11, "A dressy piece with a casual one. It can work, but it is a stretch."]
          : [3, "Very formal and very casual pieces together look accidental."];
  return { label: "Formality", points, max, note };
}

function patternPart(garments: ScoredGarment[]): ScorePart {
  const max = 15;
  const bold = garments.filter((g) => BOLD.has(g.attributes.pattern)).length;
  const [points, note] =
    bold === 0
      ? [13, "All plain: clean. A pattern or texture would add interest."]
      : bold === 1
        ? [15, "One pattern, with plain pieces to let it stand out."]
        : bold === 2
          ? [7, "Two patterns compete for attention."]
          : [2, "Too many patterns in one outfit."];
  return { label: "Pattern", points, max, note };
}

function palettePart(garments: ScoredGarment[], profile: StyleProfile | null): ScorePart {
  const max = 20;
  // What sits nearest the face matters most.
  const nearFace =
    garments.find((g) => g.category === "top") ??
    garments.find((g) => g.category === "one_piece") ??
    garments.find((g) => g.category === "outerwear");
  if (!nearFace || !profile) {
    return { label: "Suits you", points: 12, max, note: "Add a top to see how the colour near your face suits you." };
  }
  const colour = parseColor(nearFace.attributes.primary_color);
  // An exact colour-name match counts first, and "avoid" beats "best" on a tie,
  // so a yellow top is not excused by an olive in the palette. Only then does a
  // close hue count as being in the palette.
  const sameName = (list: string[]) => list.some((n) => colour.base !== null && parseColor(n).base === colour.base);
  const closeHue = (list: string[]) =>
    list.some((n) => {
      const other = parseColor(n);
      return !colour.neutral && other.base !== null && !other.neutral && hueDistance(colour.hue, other.hue) <= 12;
    });
  const name = nearFace.attributes.primary_color;
  const avoid = sameName(profile.palette_avoid);
  if (!avoid && (sameName(profile.palette_best) || closeHue(profile.palette_best))) {
    return { label: "Suits you", points: 20, max, note: `The ${name} near your face is in your best palette.` };
  }
  if (avoid || closeHue(profile.palette_avoid)) {
    return { label: "Suits you", points: 5, max, note: `The ${name} near your face is a colour that tends to wash you out.` };
  }
  if (colour.neutral) {
    return { label: "Suits you", points: 14, max, note: `A neutral ${name} near your face: fine, though not your strongest colour.` };
  }
  return { label: "Suits you", points: 12, max, note: `The ${name} near your face is neither in nor against your palette.` };
}

export function scoreOutfit(garments: ScoredGarment[], profile: StyleProfile | null): OutfitScore {
  const parts = [colourPart(garments), formalityPart(garments), patternPart(garments), palettePart(garments, profile)];
  const total = parts.reduce((sum, p) => sum + p.points, 0);
  const verdict =
    total >= 85
      ? "A strong combination."
      : total >= 70
        ? "This works well."
        : total >= 55
          ? "Wearable, with room to improve."
          : "These pieces fight each other.";
  // The tip is the note of whichever part lost the largest share of its points.
  const weakest = [...parts].sort((a, b) => a.points / a.max - b.points / b.max)[0];
  return { total, parts, verdict, tip: weakest.note };
}
