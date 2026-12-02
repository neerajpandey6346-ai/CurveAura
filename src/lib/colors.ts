/**
 * Turns the free-text colour names the tagger writes ("dusty pink", "navy
 * blue", "charcoal grey") into something drawable and comparable.
 */

/** Base colour words -> hex. Longer names are matched before shorter ones. */
const BASE: Record<string, string> = {
  black: "#1b1b1f",
  white: "#f7f6f2",
  ivory: "#f4efe1",
  cream: "#f3ead6",
  beige: "#d9c7a8",
  tan: "#c9a57a",
  camel: "#c19a6b",
  khaki: "#b8a67a",
  taupe: "#8f8172",
  brown: "#6f4e37",
  chocolate: "#4e3426",
  rust: "#b0522d",
  terracotta: "#c5694a",
  burgundy: "#6d1f2f",
  maroon: "#6b1e2b",
  wine: "#722f37",
  red: "#c8312f",
  coral: "#f0745e",
  salmon: "#f08c79",
  peach: "#f5b895",
  orange: "#e9792b",
  mustard: "#d1a22c",
  gold: "#c9a227",
  yellow: "#f0cf3c",
  lime: "#a9c94b",
  olive: "#6f7436",
  sage: "#a3b18a",
  green: "#3f8f58",
  emerald: "#1f8a5b",
  mint: "#a8dcc4",
  teal: "#1f7f86",
  turquoise: "#3cc2c0",
  aqua: "#56c5d0",
  cyan: "#32b8d6",
  denim: "#4f6f9c",
  navy: "#1f2a48",
  cobalt: "#2450b8",
  blue: "#3d6fc4",
  indigo: "#3a3d8f",
  lavender: "#b7a8dc",
  lilac: "#c3a9d9",
  purple: "#7a3f9c",
  violet: "#7b4fc0",
  plum: "#6d2c5c",
  magenta: "#c0338d",
  fuchsia: "#d63fa0",
  pink: "#e98fb0",
  rose: "#d9778c",
  blush: "#eebfc4",
  charcoal: "#3b3d42",
  slate: "#5c6773",
  grey: "#8d9096",
  gray: "#8d9096",
  silver: "#c3c6ca",
};

const NEUTRALS = new Set([
  "black", "white", "ivory", "cream", "beige", "tan", "camel", "khaki", "taupe", "brown", "chocolate",
  "charcoal", "slate", "grey", "gray", "silver", "navy", "denim",
]);

/** Plain hue words. A more specific name in the same phrase takes priority over these. */
const GENERIC = new Set(["red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "grey", "gray", "black", "white"]);

const WORDS = Object.keys(BASE).sort((a, b) => b.length - a.length);

export type ParsedColor = {
  /** The base word recognised in the name, or null. */
  base: string | null;
  hex: string;
  neutral: boolean;
  /** 0-360, meaningful only when not neutral. */
  hue: number;
};

function hexToHsl(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hslToHex(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const v = l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** "light", "dark", "pastel"... nudge the base colour so swatches look right. */
function adjust(hex: string, name: string) {
  const { h, s, l } = hexToHsl(hex);
  let light = l;
  let sat = s;
  if (/\b(light|pale|soft|baby|powder|icy|ice)\b/.test(name)) light = Math.min(0.88, l + 0.2);
  if (/\b(pastel)\b/.test(name)) [light, sat] = [Math.min(0.88, l + 0.22), s * 0.7];
  if (/\b(dark|deep|midnight|forest)\b/.test(name)) light = Math.max(0.14, l - 0.16);
  if (/\b(dusty|muted|faded|washed)\b/.test(name)) sat = s * 0.55;
  if (/\b(bright|vivid|vibrant|neon|electric|hot)\b/.test(name)) sat = Math.min(1, s * 1.3 + 0.1);
  return hslToHex(h, sat, light);
}

export function parseColor(name: string | null | undefined): ParsedColor {
  const text = (name ?? "").toLowerCase();
  // A specific name beats a generic hue word wherever it appears ("olive
  // green" is olive, "navy blue" is navy); otherwise the last word carries the
  // meaning ("blue grey" is a grey).
  let base: string | null = null;
  let specific = false;
  let at = -1;
  for (const word of WORDS) {
    const i = text.lastIndexOf(word);
    if (i < 0) continue;
    const isSpecific = !GENERIC.has(word);
    if ((isSpecific && !specific) || (isSpecific === specific && i > at)) {
      base = word;
      specific = isSpecific;
      at = i;
    }
  }
  if (!base) return { base: null, hex: "#cfc8cb", neutral: true, hue: 0 };
  const hex = adjust(BASE[base], text);
  return { base, hex, neutral: NEUTRALS.has(base), hue: hexToHsl(BASE[base]).h };
}

/** Smallest angle between two hues, 0-180. */
export const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
