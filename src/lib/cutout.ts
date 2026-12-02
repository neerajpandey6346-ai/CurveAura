import "server-only";
import path from "node:path";
import type { RawImage } from "@huggingface/transformers";
import sharp from "sharp";

/**
 * Turns a wardrobe photo into a catalogue shot: the garment cut out of its
 * background, on white, centred in a square with an even margin.
 *
 * The model (BiRefNet-lite, MIT licence, about 225 MB) runs inside the server
 * process on the CPU: no external service and no quota. It is downloaded once
 * into .model-cache on first use and takes roughly 10 seconds per photo.
 */

const MODEL = "onnx-community/BiRefNet_lite-ONNX";
const SIZE = 1024; // output square, px
const MARGIN = 0.07; // white space around the garment, as a share of the square
const WORK_EDGE = 1024; // the photo is shrunk to this before segmentation

type Runtime = { segment: (image: RawImage) => Promise<RawImage | RawImage[]>; RawImage: typeof RawImage };
let runtime: Promise<Runtime> | null = null;

/** The model runtime is heavy, so it is loaded only when a photo is first cleaned. */
const getRuntime = () =>
  (runtime ??= (async () => {
    const tf = await import("@huggingface/transformers");
    tf.env.cacheDir = process.env.MODEL_CACHE_DIR || path.join(process.cwd(), ".model-cache");
    const segment = (await tf.pipeline("background-removal", MODEL, { dtype: "fp32" })) as unknown as Runtime["segment"];
    return { segment, RawImage: tf.RawImage };
  })().catch((err) => {
    runtime = null; // let the next request retry (for example after a failed download)
    throw err;
  }));

// One photo at a time: the model is memory-hungry and gains nothing from running in parallel on a CPU.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
};

export const cleanPhotoEnabled = () => process.env.CLEAN_PHOTOS !== "off";

/**
 * Returns the cleaned JPEG, or null when the photo should be left as it is:
 * the feature is off, the model failed, or the cut-out is implausible (almost
 * nothing or almost everything was kept, which means no clear subject).
 */
export async function cleanGarmentPhoto(photo: Buffer): Promise<Buffer | null> {
  if (!cleanPhotoEnabled()) return null;
  try {
    return await inTurn(async () => {
      const { data, info } = await sharp(photo)
        .rotate()
        .resize(WORK_EDGE, WORK_EDGE, { fit: "inside", withoutEnlargement: true })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const { segment, RawImage } = await getRuntime();
      const out = await segment(new RawImage(new Uint8ClampedArray(data), info.width, info.height, 3));
      const cut = Array.isArray(out) ? out[0] : out;
      if (cut.channels !== 4) return null;

      // Bounding box of the garment, and how much of the frame it fills.
      const { width, height } = cut;
      const px = cut.data;
      let [minX, minY, maxX, maxY, kept] = [width, height, -1, -1, 0];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (px[(y * width + x) * 4 + 3] > 40) {
            kept++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      const share = kept / (width * height);
      if (share < 0.03 || share > 0.92 || maxX < 0) return null;

      const inner = Math.round(SIZE * (1 - 2 * MARGIN));
      const garment = await sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), {
        raw: { width, height, channels: 4 },
      })
        .extract({ left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 })
        .resize(inner, inner, { fit: "inside" })
        .png()
        .toBuffer();

      return sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: "#ffffff" } })
        .composite([{ input: garment, gravity: "centre" }])
        .jpeg({ quality: 90 })
        .toBuffer();
    });
  } catch (err) {
    console.error("[cutout] could not clean the photo:", err instanceof Error ? err.message : err);
    return null;
  }
}
