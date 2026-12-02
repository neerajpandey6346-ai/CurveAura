import assert from "node:assert/strict";
import { test } from "node:test";
import { parseColor } from "../src/lib/colors.ts";
import { scoreOutfit } from "../src/lib/score.ts";

const g = (category: string, primary_color: string, formality = 2, pattern = "solid") =>
  ({ category, attributes: { primary_color, formality, pattern } }) as never;
const profile = { palette_best: ["olive green", "rust", "navy"], palette_avoid: ["neon yellow", "icy pink"] } as never;

test("parseColor recognises names, neutrals and modifiers", () => {
  assert.equal(parseColor("navy blue").base, "navy");
  assert.equal(parseColor("navy blue").neutral, true);
  assert.equal(parseColor("light blue").base, "blue");
  assert.equal(parseColor("light blue").neutral, false);
  assert.equal(parseColor("charcoal grey").neutral, true);
  assert.equal(parseColor("dusty pink").base, "pink");
  assert.notEqual(parseColor("light blue").hex, parseColor("dark blue").hex);
  assert.equal(parseColor("olive green").base, "olive");
  assert.equal(parseColor("blue grey").base, "grey");
  assert.equal(parseColor("charcoal grey").base, "charcoal");
  assert.equal(parseColor("mustard yellow").base, "mustard");
  assert.equal(parseColor("zzz").base, null);
  assert.equal(parseColor(undefined).neutral, true);
  assert.match(parseColor("medium blue denim").hex, /^#[0-9a-f]{6}$/);
});

test("a neutral base with one accent in the palette scores high", () => {
  const s = scoreOutfit([g("top", "olive green", 3), g("bottom", "navy blue", 3)], profile);
  assert.ok(s.total >= 85, String(s.total));
  assert.equal(s.parts.length, 4);
  assert.equal(s.parts.reduce((n, p) => n + p.max, 0), 100);
});

test("clashing colours, mixed formality and two patterns score low", () => {
  const s = scoreOutfit([g("top", "neon yellow", 5, "floral"), g("bottom", "purple", 1, "checked")], profile);
  assert.ok(s.total <= 45, String(s.total));
});

test("each rule moves the score the right way", () => {
  const base = scoreOutfit([g("top", "white", 2), g("bottom", "navy", 2)], profile).total;
  assert.ok(scoreOutfit([g("top", "white", 5), g("bottom", "navy", 1)], profile).total < base, "formality gap");
  assert.ok(
    scoreOutfit([g("top", "white", 2, "striped"), g("bottom", "navy", 2, "checked")], profile).total < base,
    "two patterns",
  );
  const best = scoreOutfit([g("top", "rust", 2), g("bottom", "navy", 2)], profile);
  const avoid = scoreOutfit([g("top", "neon yellow", 2), g("bottom", "navy", 2)], profile);
  assert.ok(best.total > avoid.total, "palette");
  assert.match(avoid.tip, /wash you out/);
});

test("works without a profile and for a one-piece", () => {
  const s = scoreOutfit([g("one_piece", "red", 4)], null);
  assert.ok(s.total > 0 && s.total <= 100);
});
