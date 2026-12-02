import "server-only";
import { Client, handle_file } from "@gradio/client";
import sharp from "sharp";
import type { Category } from "../constants";

export class TryOnError extends Error {}

/** One garment to put on the person. */
export type TryOnPiece = { image: Blob; category: Category; description: string };

type Provider = {
  defaultSpace: string;
  /** Can it dress the lower body (trousers, skirts) as well as the top? */
  lowerBody: boolean;
  run: (space: string, token: HfToken, person: Blob, pieces: TryOnPiece[]) => Promise<Blob>;
};
type HfToken = `hf_${string}` | undefined;

/**
 * Call 4. Providers are Hugging Face Spaces called through Gradio. TRYON_PROVIDER
 * is a comma-separated list tried in order, so a busy Space falls through to
 * the next one:
 *
 * - `local`: FASHN VTON v1.5 running on this computer (see TRYON_LOCAL_URL).
 *   No quota, but minutes per image. Tops, bottoms and one-pieces.
 * - `fashn`: FASHN VTON v1.5, Apache-2.0. Tops, bottoms and one-pieces.
 * - `leffa`: Leffa, MIT. Tops, bottoms and one-pieces.
 * - `idm-vton`: IDM-VTON, non-commercial licence. Upper body only.
 *
 * These are shared free GPUs: set HF_TOKEN, because anonymous callers get
 * only a handful of runs a day. To use a duplicate of a Space on your own
 * account, set TRYON_SPACE_FASHN / TRYON_SPACE_LEFFA / TRYON_SPACE_IDM_VTON.
 */
const PROVIDERS: Record<string, Provider> = {
  local: { defaultSpace: "http://127.0.0.1:8765", lowerBody: true, run: local },
  fashn: { defaultSpace: "fashn-ai/fashn-vton-1.5", lowerBody: true, run: fashn },
  leffa: { defaultSpace: "franciszzj/Leffa", lowerBody: true, run: leffa },
  "idm-vton": { defaultSpace: "yisol/IDM-VTON", lowerBody: false, run: idmVton },
};
const ALIASES: Record<string, string> = { "hf-space": "idm-vton" }; // earlier name

/** Configured provider names, in order, with unknown names dropped. */
export function tryOnProviders(): string[] {
  return (process.env.TRYON_PROVIDER || "fashn,leffa")
    .split(",")
    .map((name) => ALIASES[name.trim()] ?? name.trim())
    .filter((name) => name in PROVIDERS);
}

/** The Space id (or, for `local`, the server URL) a provider talks to. */
const spaceFor = (name: string) =>
  name === "local" ? process.env.TRYON_LOCAL_URL || PROVIDERS.local.defaultSpace :
  process.env[`TRYON_SPACE_${name.toUpperCase().replace(/-/g, "_")}`] || PROVIDERS[name].defaultSpace;

export const tryOnEnabled = () => tryOnProviders().length > 0;
/** True when the first-choice provider can dress the lower body too. */
export const tryOnSupportsLowerBody = () => PROVIDERS[tryOnProviders()[0]]?.lowerBody ?? false;

export type TryOnResult = {
  image: Blob;
  /** How many of the requested pieces were actually rendered (in order). */
  rendered: number;
  provider: string;
};

/**
 * Renders the pieces on the person, in the order given, and returns one image.
 * A provider that cannot dress the lower body renders only the first piece.
 */
export async function generateTryOn(person: Blob, pieces: TryOnPiece[]): Promise<TryOnResult> {
  const names = tryOnProviders();
  if (names.length === 0) throw new TryOnError("Try-on images are switched off.");
  if (pieces.length === 0) throw new TryOnError("Nothing to render.");
  const token = process.env.HF_TOKEN as HfToken;

  let lastError: unknown;
  for (const name of names) {
    const provider = PROVIDERS[name];
    const usable = provider.lowerBody ? pieces : pieces.slice(0, 1);
    try {
      const image = await provider.run(spaceFor(name), token, person, usable);
      return { image, rendered: usable.length, provider: `${name}:${spaceFor(name)}` };
    } catch (err) {
      // busy, out of quota or broken: try the next provider. "Out of quota"
      // is the more useful message to end on, so keep it once seen.
      if (!(lastError instanceof TryOnError && /allowance is used up/.test(lastError.message))) lastError = err;
    }
  }
  throw lastError instanceof TryOnError ? lastError : new TryOnError("The image could not be generated.");
}

/* ---------- shared helpers ---------- */

const jpegBlob = (buffer: Buffer) => new Blob([new Uint8Array(buffer)], { type: "image/jpeg" });

async function predict(space: string, token: HfToken, endpoint: string, payload: Record<string, unknown>) {
  let result;
  for (let attempt = 0; ; attempt++) {
    try {
      const app = await Client.connect(space, token ? { token } : {});
      result = await app.predict(endpoint, payload);
      break;
    } catch (err) {
      const message = errorMessage(err);
      // Shared free GPUs say "busy" for a few seconds at a time; wait and try again.
      if (/currently busy|queue is full|no gpu was available/i.test(message) && attempt < BUSY_WAITS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, BUSY_WAITS_MS[attempt]));
        continue;
      }
      console.error(`[tryon] ${space}${endpoint} failed:`, message.slice(0, 500));
      throw toTryOnError(message);
    }
  }
  const first = (result.data as unknown[])?.[0] as { url?: string } | string | undefined;
  const url = typeof first === "string" ? first : first?.url;
  if (!url) throw new TryOnError("The image service returned no image.");
  const res = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new TryOnError(`Could not download the generated image (HTTP ${res.status}).`);
  return res.blob();
}

const BUSY_WAITS_MS = [5000, 10000];

const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err);

function toTryOnError(message: string) {
  // The daily GPU allowance of the Hugging Face account is spent: retrying today cannot help.
  if (/\bquota\b|runs limit/i.test(message)) {
    return new TryOnError(
      "Today's free preview allowance is used up, so retrying will not help. Previews will work again tomorrow.",
    );
  }
  if (/rate limit|too many requests|\bbusy\b|queue is full|no gpu was available/i.test(message)) {
    return new TryOnError("The free image service is busy right now. Please try again in a few minutes.");
  }
  return new TryOnError(`The image service failed: ${message.slice(0, 160)}`);
}

/**
 * Dress the legs before the torso. An untucked top hangs over the waistband,
 * so rendering it last hides the join; the other way round leaves a strip of
 * the person's original trousers showing under the new top.
 */
const bottomFirst = (pieces: TryOnPiece[]) =>
  [...pieces].sort((a, b) => Number(b.category === "bottom") - Number(a.category === "bottom"));

/* ---------- FASHN VTON v1.5 ---------- */

const FASHN_CATEGORY: Partial<Record<Category, "tops" | "bottoms" | "one-pieces">> = {
  top: "tops",
  outerwear: "tops",
  bottom: "bottoms",
  one_piece: "one-pieces",
};

/** One pass per garment; each pass dresses the result of the one before. */
async function fashn(space: string, token: HfToken, personPhoto: Blob, pieces: TryOnPiece[]): Promise<Blob> {
  let person = await fashnPerson(personPhoto);
  for (const piece of bottomFirst(pieces)) {
    const category = FASHN_CATEGORY[piece.category];
    if (!category) continue;
    person = await predict(space, token, "/try_on", {
      person_image: handle_file(person),
      garment_image: handle_file(piece.image),
      category,
      garment_photo_type: "flat-lay", // wardrobe photos are of the garment on its own
      num_timesteps: 50,
      guidance_scale: 1.5,
      seed: 42,
      segmentation_free: true,
    });
  }
  return person;
}

/** The shape FASHN VTON is given: the photo's own proportions, capped in size. */
async function fashnPerson(photo: Blob) {
  return jpegBlob(
    await sharp(Buffer.from(await photo.arrayBuffer()))
      .rotate()
      .resize(1024, 1536, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer(),
  );
}

/* ---------- FASHN VTON v1.5 on this computer ---------- */

/** Per garment. An M1 Pro takes about 2.5 minutes; slower machines get headroom. */
const LOCAL_TIMEOUT_MS = 12 * 60 * 1000;

async function local(url: string, _token: HfToken, personPhoto: Blob, pieces: TryOnPiece[]): Promise<Blob> {
  let person = await fashnPerson(personPhoto);
  for (const piece of bottomFirst(pieces)) {
    const category = FASHN_CATEGORY[piece.category];
    if (!category) continue;
    const form = new FormData();
    form.set("person", person, "person.jpg");
    form.set("garment", piece.image, "garment.jpg");
    form.set("category", category);
    form.set("garment_photo_type", "flat-lay");
    let res: Response;
    try {
      res = await fetch(`${url}/try_on`, { method: "POST", body: form, signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS) });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      console.error(`[tryon] local server at ${url}:`, errorMessage(err));
      throw new TryOnError(
        timedOut
          ? "The local try-on server took too long to answer."
          : "The local try-on server is not running. Start it with start.sh in the curveaura-tryon folder.",
      );
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 160);
      console.error(`[tryon] local server answered ${res.status}:`, detail);
      throw new TryOnError(`The local try-on server failed (HTTP ${res.status}).`);
    }
    person = await res.blob();
  }
  return person;
}

/* ---------- Leffa ---------- */

const LEFFA_TYPE: Partial<Record<Category, "upper_body" | "lower_body" | "dresses">> = {
  top: "upper_body",
  outerwear: "upper_body",
  bottom: "lower_body",
  one_piece: "dresses",
};

async function leffa(space: string, token: HfToken, personPhoto: Blob, pieces: TryOnPiece[]): Promise<Blob> {
  // Leffa works on 768x1024 (3:4). Pad the photo to that shape rather than
  // crop it, so a full-length photo keeps its head and feet, then cut the
  // padding off the result.
  const W = 768;
  const H = 1024;
  const upright = await sharp(Buffer.from(await personPhoto.arrayBuffer())).rotate().toBuffer();
  const meta = await sharp(upright).metadata();
  const scale = Math.min(W / (meta.width ?? W), H / (meta.height ?? H));
  const inner = { width: Math.round((meta.width ?? W) * scale), height: Math.round((meta.height ?? H) * scale) };
  let person = jpegBlob(
    await sharp(upright).resize(W, H, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer(),
  );
  for (const piece of bottomFirst(pieces)) {
    const type = LEFFA_TYPE[piece.category];
    if (!type) continue;
    person = await predict(space, token, "/leffa_predict_vt", {
      src_image_path: handle_file(person),
      ref_image_path: handle_file(piece.image),
      ref_acceleration: false,
      step: 30,
      scale: 2.5,
      seed: 42,
      vt_model_type: type === "upper_body" ? "viton_hd" : "dress_code",
      vt_garment_type: type,
      vt_repaint: false,
    });
  }
  // Remove the padding (the output may be a different size from the input).
  const out = Buffer.from(await person.arrayBuffer());
  const size = await sharp(out).metadata();
  const k = (size.width ?? W) / W;
  const crop = {
    left: Math.round(((W - inner.width) / 2) * k),
    top: Math.round(((H - inner.height) / 2) * k),
    width: Math.min(size.width ?? W, Math.round(inner.width * k)),
    height: Math.min(size.height ?? H, Math.round(inner.height * k)),
  };
  return jpegBlob(await sharp(out).extract(crop).jpeg({ quality: 92 }).toBuffer());
}

/* ---------- IDM-VTON (upper body only) ---------- */

/**
 * IDM-VTON works on a 3:4 portrait. Its own "auto-crop" option dresses a
 * centre crop and pastes it back into the original, which leaves a visible
 * rectangle (and the old clothes outside it) on any photo that is not 3:4.
 * So the photo is cropped to 3:4 here, keeping the head at the top, and the
 * model returns the whole dressed image.
 */
async function idmVton(space: string, token: HfToken, personPhoto: Blob, pieces: TryOnPiece[]): Promise<Blob> {
  const person = jpegBlob(
    await sharp(Buffer.from(await personPhoto.arrayBuffer()))
      .rotate()
      .resize(768, 1024, { fit: "cover", position: "north" })
      .jpeg({ quality: 92 })
      .toBuffer(),
  );
  const piece = pieces[0];
  return predict(space, token, "/tryon", {
    dict: { background: handle_file(person), layers: [], composite: null },
    garm_img: handle_file(piece.image),
    garment_des: piece.description.slice(0, 200),
    is_checked: true, // auto-generate the mask
    is_checked_crop: false, // already 3:4; avoids the paste-back seam
    denoise_steps: 30,
    seed: 42,
  });
}
