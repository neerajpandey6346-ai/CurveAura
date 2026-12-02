"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BUILDS, CONTRASTS, DEPTHS, LIMITS, UNDERTONES } from "@/lib/constants";
import { api } from "@/lib/fetcher";
import { ACCEPTED_IMAGES, compressImage } from "@/lib/image-client";
import type { Preferences, ProfileDTO, StyleProfile } from "@/lib/schemas";
import { Button, Chip, Field, Input, Notice, Select } from "./ui";

/* ---------- Height ---------- */

const toFeet = (cm: number) => {
  const totalIn = Math.round(cm / 2.54);
  return { ft: Math.floor(totalIn / 12), inch: totalIn % 12 };
};

/** Height in cm or feet and inches. Reports centimetres (or null while empty). */
export function HeightInput({ value, onChange }: { value: number | null; onChange: (cm: number | null) => void }) {
  const [unit, setUnit] = useState<"cm" | "ft">("cm");
  const feet = value ? toFeet(value) : { ft: 0, inch: 0 };
  const fromFeet = (ft: number, inch: number) => onChange(ft || inch ? Math.round((ft * 12 + inch) * 2.54) : null);

  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-medium">
        Height
        <span className="flex gap-1.5">
          <Chip selected={unit === "cm"} onClick={() => setUnit("cm")}>
            cm
          </Chip>
          <Chip selected={unit === "ft"} onClick={() => setUnit("ft")}>
            ft / in
          </Chip>
        </span>
      </legend>
      {unit === "cm" ? (
        <Input
          type="number"
          inputMode="numeric"
          aria-label="Height in centimetres"
          placeholder="e.g. 168"
          min={LIMITS.heightMin}
          max={LIMITS.heightMax}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        />
      ) : (
        <div className="flex gap-2">
          <Input
            type="number"
            inputMode="numeric"
            aria-label="Feet"
            placeholder="ft"
            min={3}
            max={7}
            value={feet.ft || ""}
            onChange={(e) => fromFeet(Number(e.target.value), feet.inch)}
          />
          <Input
            type="number"
            inputMode="numeric"
            aria-label="Inches"
            placeholder="in"
            min={0}
            max={11}
            value={value ? feet.inch : ""}
            onChange={(e) => fromFeet(feet.ft, Number(e.target.value))}
          />
        </div>
      )}
      <span className="mt-1 block text-xs text-muted">Used to judge lengths and proportions.</span>
    </fieldset>
  );
}

export const validHeight = (cm: number | null): cm is number =>
  cm !== null && Number.isInteger(cm) && cm >= LIMITS.heightMin && cm <= LIMITS.heightMax;

/* ---------- Photo + height ---------- */

/** Upload (or retake) the upper-half photo together with height. */
export function PhotoHeightForm({
  initialHeight,
  submitLabel,
  onDone,
}: {
  initialHeight: number | null;
  submitLabel: string;
  onDone: (profile: ProfileDTO) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [height, setHeight] = useState<number | null>(initialHeight);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setError("Choose a photo first.");
    if (!validHeight(height)) return setError("Enter your height between 120 and 220 cm.");
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("photo", await compressImage(file), "photo.jpg");
      form.set("height_cm", String(height));
      const { profile } = await api<{ profile: ProfileDTO }>("/api/profile/photo", { method: "POST", body: form });
      onDone(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex gap-4">
        <div className="relative aspect-[3/4] w-32 shrink-0 overflow-hidden rounded-2xl border border-dashed border-brand/50 bg-brand-soft">
          {preview ? (
            <img src={preview} alt="Your selected photo" className="size-full object-cover" />
          ) : (
            // Framing guide: head near the top, frame ends at the waist.
            <svg viewBox="0 0 90 120" className="size-full text-brand/50" aria-hidden="true">
              <circle cx="45" cy="34" r="15" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 120 V92 Q12 62 45 62 Q78 62 78 92 V120" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          )}
        </div>
        <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted">
          <li>
            <strong className="font-semibold text-ink">Full length, head to feet</strong>, to preview whole outfits
            (head to waist previews tops only)
          </li>
          <li>Facing the camera, arms by your sides, fitted clothes</li>
          <li>Phone propped up about 2 m away, or a mirror photo; not an arm&apos;s-length selfie</li>
          <li>Just you, in bright even light, no filters</li>
        </ul>
      </div>
      <Field label="Your photo" hint="JPEG, PNG, WebP or HEIC, up to 10 MB.">
        <input
          type="file"
          accept={ACCEPTED_IMAGES}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError(null);
          }}
          className="block w-full text-sm file:mr-3 file:min-h-10 file:rounded-full file:border-0 file:bg-brand-soft file:px-4 file:font-medium file:text-brand"
        />
      </Field>
      <HeightInput value={height} onChange={setHeight} />
      {error && <Notice>{error}</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        {busy ? "Reading your colouring…" : submitLabel}
      </Button>
    </form>
  );
}

/* ---------- Style profile editor ---------- */

const toList = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function EnumField<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Every value the AI read from the photo is editable, plus optional preferences. */
export function ProfileEditor({
  profile,
  submitLabel,
  onSaved,
}: {
  profile: ProfileDTO & { style_profile: StyleProfile };
  submitLabel: string;
  onSaved: (profile: ProfileDTO) => void;
}) {
  const [style, setStyle] = useState<StyleProfile>(profile.style_profile);
  const [best, setBest] = useState(profile.style_profile.palette_best.join(", "));
  const [avoid, setAvoid] = useState(profile.style_profile.palette_avoid.join(", "));
  const [height, setHeight] = useState<number | null>(profile.height_cm);
  const [prefs, setPrefs] = useState<Preferences>(profile.preferences ?? {});
  const [liked, setLiked] = useState((profile.preferences?.styles_liked ?? []).join(", "));
  const [avoided, setAvoided] = useState((profile.preferences?.styles_avoided ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = <K extends keyof StyleProfile>(key: K, value: StyleProfile[K]) => {
    setStyle((s) => ({ ...s, [key]: value }));
    setSaved(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validHeight(height)) return setError("Enter your height between 120 and 220 cm.");
    if (!style.hair_color.trim()) return setError("Enter your hair colour.");
    setBusy(true);
    setError(null);
    try {
      const { profile: next } = await api<{ profile: ProfileDTO }>("/api/profile", {
        method: "PATCH",
        json: {
          height_cm: height,
          style_profile: { ...style, palette_best: toList(best), palette_avoid: toList(avoid) },
          preferences: {
            gender_presentation: prefs.gender_presentation || undefined,
            fit_preference: prefs.fit_preference || undefined,
            styles_liked: toList(liked),
            styles_avoided: toList(avoided),
          },
        },
      });
      setSaved(true);
      onSaved(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <EnumField label="Skin undertone" options={UNDERTONES} value={style.skin_undertone} onChange={(v) => set("skin_undertone", v)} />
        <EnumField label="Skin depth" options={DEPTHS} value={style.skin_depth} onChange={(v) => set("skin_depth", v)} />
        <Field label="Hair colour">
          <Input value={style.hair_color} maxLength={60} onChange={(e) => set("hair_color", e.target.value)} />
        </Field>
        <EnumField label="Contrast" options={CONTRASTS} value={style.contrast} onChange={(v) => set("contrast", v)} />
        <EnumField label="Build" options={BUILDS} value={style.build} onChange={(v) => set("build", v)} />
      </div>
      <HeightInput value={height} onChange={setHeight} />
      <Field label="Colours that suit you" hint="Separate with commas.">
        <Input value={best} onChange={(e) => setBest(e.target.value)} />
      </Field>
      <Field label="Colours to avoid" hint="Separate with commas.">
        <Input value={avoid} onChange={(e) => setAvoid(e.target.value)} />
      </Field>

      <fieldset className="space-y-3 border-t border-line pt-5">
        <legend className="float-left mb-3 w-full text-sm font-semibold">Preferences (optional)</legend>
        <div className="clear-both grid grid-cols-2 gap-3">
          <Field label="I usually dress">
            <Select
              value={prefs.gender_presentation ?? ""}
              onChange={(e) => setPrefs((p) => ({ ...p, gender_presentation: e.target.value }))}
            >
              <option value="">No preference</option>
              <option value="feminine">Feminine</option>
              <option value="masculine">Masculine</option>
              <option value="androgynous">Androgynous</option>
            </Select>
          </Field>
          <Field label="Preferred fit">
            <Select
              value={prefs.fit_preference ?? ""}
              onChange={(e) => setPrefs((p) => ({ ...p, fit_preference: e.target.value }))}
            >
              <option value="">No preference</option>
              <option value="fitted">Fitted</option>
              <option value="regular">Regular</option>
              <option value="relaxed">Relaxed</option>
              <option value="oversized">Oversized</option>
            </Select>
          </Field>
        </div>
        <Field label="Styles I like" hint="For example: minimal, streetwear, classic.">
          <Input value={liked} onChange={(e) => setLiked(e.target.value)} />
        </Field>
        <Field label="Styles I avoid">
          <Input value={avoided} onChange={(e) => setAvoided(e.target.value)} />
        </Field>
      </fieldset>

      {error && <Notice>{error}</Notice>}
      {saved && <Notice tone="good">Saved.</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
