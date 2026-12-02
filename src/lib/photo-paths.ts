/**
 * A garment has up to two stored photos: the one that was uploaded, and a
 * cleaned copy next to it ("<original path>.clean.jpg"). The garment's
 * image_path column says which one is in use.
 */
const CLEAN_SUFFIX = ".clean.jpg";

export const cleanPathFor = (originalPath: string) => `${originalPath}${CLEAN_SUFFIX}`;
export const isCleanPath = (imagePath: string) => imagePath.endsWith(CLEAN_SUFFIX);
export const originalPathOf = (imagePath: string) =>
  isCleanPath(imagePath) ? imagePath.slice(0, -CLEAN_SUFFIX.length) : imagePath;
