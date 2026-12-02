"use client";

import { LIMITS } from "./constants";

export const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/heic,image/heif";

/**
 * Shrinks a photo to at most 1568 px on its long edge and re-encodes it as
 * JPEG. Drawing to a canvas also discards EXIF data (including location).
 * HEIC decodes only where the browser supports it (Safari); elsewhere the
 * user is asked for a JPEG or PNG.
 */
export async function compressImage(file: File): Promise<Blob> {
  if (file.size > LIMITS.uploadBytes) throw new Error("That photo is larger than 10 MB.");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Your browser could not read that image. Please use a JPEG or PNG.");
  }
  const scale = Math.min(1, LIMITS.imageMaxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not process that image.");
  // JPEG has no transparency: paint white first so cut-out garment photos stay clean.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("Your browser could not process that image.");
  return blob;
}
