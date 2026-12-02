import assert from "node:assert/strict";
import { test } from "node:test";
import { canBuildOutfit, validateOutfits } from "../src/lib/validate-outfits.ts";

const wardrobe = [
  { id: "t1", category: "top" },
  { id: "t2", category: "top" },
  { id: "b1", category: "bottom" },
  { id: "b2", category: "bottom" },
  { id: "d1", category: "one_piece" },
  { id: "o1", category: "outerwear" },
  { id: "o2", category: "outerwear" },
  { id: "s1", category: "footwear" },
  { id: "a1", category: "accessory" },
  { id: "a2", category: "accessory" },
  { id: "a3", category: "accessory" },
] as const;
const items = wardrobe.map((g) => ({ ...g }));

const outfit = (rank: number, item_ids: string[]) => ({
  rank,
  item_ids,
  score: 80.4,
  verdict: "v",
  reasons: ["r"],
  tip: "t",
});

test("accepts top + bottom with layers, and a one-piece", () => {
  const { valid, errors } = validateOutfits(
    [outfit(1, ["t1", "b1", "o1", "s1", "a1", "a2"]), outfit(2, ["d1", "s1"])],
    items,
  );
  assert.equal(errors.length, 0);
  assert.equal(valid.length, 2);
  assert.equal(valid[0].score, 80);
});

test("rejects ids that are not in the wardrobe", () => {
  const { valid, errors } = validateOutfits([outfit(1, ["t1", "b1", "ghost"])], items);
  assert.equal(valid.length, 0);
  assert.match(errors[0], /not in the wardrobe: ghost/);
});

test("rejects broken structure", () => {
  const bad = [
    ["t1"], // no bottom
    ["t1", "t2", "b1"], // two tops
    ["d1", "t1"], // one-piece plus top
    ["t1", "b1", "o1", "o2"], // two outerwear
    ["t1", "b1", "a1", "a2", "a3"], // three accessories
    ["t1", "b1", "b1"], // duplicate
    ["s1", "a1"], // no core garment
  ];
  for (const ids of bad) {
    const { valid } = validateOutfits([outfit(1, ids)], items);
    assert.equal(valid.length, 0, ids.join(","));
  }
});

test("drops a second outfit with the same top and bottom pair, and re-ranks", () => {
  const { valid, errors } = validateOutfits(
    [outfit(1, ["t1", "b1"]), outfit(2, ["b1", "t1", "s1"]), outfit(3, ["t2", "b1"])],
    items,
  );
  assert.deepEqual(valid.map((o) => [o.rank, o.item_ids.join("+")]), [[1, "t1+b1"], [2, "t2+b1"]]);
  assert.equal(errors.length, 1);
});

test("enforces must-include, exclude and no repeats", () => {
  const rules = { mustInclude: "t1", exclude: ["b2"], previous: [["b1", "t1", "s1"]] };
  assert.equal(validateOutfits([outfit(1, ["t2", "b1"])], items, rules).valid.length, 0);
  assert.equal(validateOutfits([outfit(1, ["t1", "b2"])], items, rules).valid.length, 0);
  assert.equal(validateOutfits([outfit(1, ["t1", "b1"])], items, rules).valid.length, 0);
  assert.equal(validateOutfits([outfit(1, ["t1", "b1"])], items, { mustInclude: "t1" }).valid.length, 1);
});

test("canBuildOutfit", () => {
  assert.equal(canBuildOutfit([{ id: "t", category: "top" }]), false);
  assert.equal(canBuildOutfit([{ id: "t", category: "top" }, { id: "b", category: "bottom" }]), true);
  assert.equal(canBuildOutfit([{ id: "d", category: "one_piece" }]), true);
});
