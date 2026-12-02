import "server-only";
import { ApiError } from "./api";
import { BUCKET, LIMITS } from "./constants";
import { createAdminClient } from "./supabase/server";

const bucket = () => createAdminClient().storage.from(BUCKET);

export async function signedUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const { data, error } = await bucket().createSignedUrls(wanted, LIMITS.signedUrlSeconds);
  if (error) throw new Error(`Storage error: ${error.message}`);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) out.set(item.path, item.signedUrl);
  }
  return out;
}

export async function uploadImage(path: string, bytes: ArrayBuffer | Buffer, contentType: string) {
  const { error } = await bucket().upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`Storage error: ${error.message}`);
}

export async function downloadImage(path: string): Promise<Blob> {
  const { data, error } = await bucket().download(path);
  if (error || !data) throw new Error(`Storage error: ${error?.message ?? "file missing"}`);
  return data;
}

export async function fileExists(path: string): Promise<boolean> {
  const { data, error } = await bucket().exists(path);
  return !error && Boolean(data);
}

export async function removeFiles(paths: (string | null | undefined)[]) {
  const wanted = paths.filter((p): p is string => Boolean(p));
  if (wanted.length === 0) return;
  const { error } = await bucket().remove(wanted);
  if (error) throw new Error(`Storage error: ${error.message}`);
}

/** Deletes every file a user owns (their `<user id>/` prefix). */
export async function removeAllUserFiles(userId: string) {
  for (const folder of ["profile", "garments", "tryon"]) {
    for (;;) {
      const { data, error } = await bucket().list(`${userId}/${folder}`, { limit: 100 });
      if (error) throw new Error(`Storage error: ${error.message}`);
      if (!data || data.length === 0) break;
      await removeFiles(data.map((f) => `${userId}/${folder}/${f.name}`));
      if (data.length < 100) break;
    }
  }
}

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47];
const isWebp = (b: Uint8Array) =>
  String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";

/**
 * Reads an uploaded image from a multipart form. The browser has already
 * re-encoded it to JPEG (which also strips EXIF); the type is verified from
 * the file's bytes rather than trusting the declared content type.
 */
export async function readImageField(form: FormData, field: string) {
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "No photo was uploaded.");
  if (file.size > LIMITS.uploadBytes) throw new ApiError(413, "That photo is larger than 10 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const head = new Uint8Array(bytes.subarray(0, 12));
  const starts = (sig: number[]) => sig.every((v, i) => head[i] === v);
  const mime = starts(JPEG) ? "image/jpeg" : starts(PNG) ? "image/png" : isWebp(head) ? "image/webp" : null;
  if (!mime) throw new ApiError(415, "That file is not a supported image. Use JPEG, PNG, WebP or HEIC.");
  return { bytes, mime, ext: mime.split("/")[1].replace("jpeg", "jpg") };
}
