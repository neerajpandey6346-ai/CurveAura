"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CATEGORIES, CATEGORY_LABELS, FITS, FORMALITY_LABELS, PATTERNS, SEASONS, type Category } from "@/lib/constants";
import { api } from "@/lib/fetcher";
import type { GarmentAttributes, GarmentDTO } from "@/lib/schemas";
import { Button, Chip, cx, Field, Input, Notice, Select } from "./ui";

export const garmentAlt = (g: GarmentDTO) => `${CATEGORY_LABELS[g.category]}: ${g.attributes.description}`;
export const garmentName = (g: GarmentDTO) => `${g.attributes.primary_color} ${g.attributes.subtype}`;

/** Square garment photo with a fallback when the image is missing. */
export function GarmentImage({ garment, className }: { garment: GarmentDTO | undefined; className?: string }) {
  return (
    <div
      className={cx(
        "aspect-square overflow-hidden rounded-xl",
        garment?.photo === "clean" ? "bg-white ring-1 ring-line ring-inset" : "bg-brand-soft",
        className,
      )}
    >
      {garment?.url ? (
        <img
          src={garment.url}
          alt={garmentAlt(garment)}
          loading="lazy"
          // A cleaned photo is already square with its own margin: show all of it.
          className={cx("size-full", garment.photo === "clean" ? "object-contain" : "object-cover")}
        />
      ) : (
        <div className="flex size-full items-center justify-center p-2 text-center text-xs text-muted">
          {garment ? garmentName(garment) : "Item removed"}
        </div>
      )}
    </div>
  );
}

/** Tap-to-select garment thumbnails. Single- or multi-select. */
export function GarmentPicker({
  garments,
  selected,
  onChange,
  multiple,
  label,
}: {
  garments: GarmentDTO[];
  selected: string[];
  onChange: (ids: string[]) => void;
  multiple?: boolean;
  label: string;
}) {
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter((s) => s !== id));
    else onChange(multiple ? [...selected, id] : [id]);
  };
  return (
    <ul aria-label={label} className="flex gap-2 overflow-x-auto pb-2">
      {garments.map((g) => {
        const on = selected.includes(g.id);
        return (
          <li key={g.id} className="shrink-0">
            <button
              type="button"
              aria-pressed={on}
              aria-label={garmentName(g)}
              onClick={() => toggle(g.id)}
              className={cx("relative block w-20 rounded-xl border-2", on ? "border-brand" : "border-transparent")}
            >
              <GarmentImage garment={g} />
              {on && (
                <span aria-hidden="true" className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-brand text-xs text-white">
                  ✓
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const toList = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Dialog for correcting a garment's auto-tags, or deleting it. */
export function GarmentEditor({
  garment,
  onClose,
  onSaved,
  onDeleted,
  onPhotoChanged,
}: {
  /** Called when the photo is swapped, so the list behind the dialog updates too. */
  onPhotoChanged?: (g: GarmentDTO) => void;
  garment: GarmentDTO;
  onClose: () => void;
  onSaved: (g: GarmentDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState<Category>(garment.category);
  const [attrs, setAttrs] = useState<GarmentAttributes>(garment.attributes);
  const [secondary, setSecondary] = useState(garment.attributes.secondary_colors.join(", "));
  const [tags, setTags] = useState(garment.attributes.style_tags.join(", "));
  const [busy, setBusy] = useState<"save" | "delete" | "photo" | null>(null);
  const [shown, setShown] = useState(garment);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const set = <K extends keyof GarmentAttributes>(key: K, value: GarmentAttributes[K]) =>
    setAttrs((a) => ({ ...a, [key]: value }));

  const run = async (kind: "save" | "delete" | "photo", fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(null);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    run("save", async () => {
      const { garment: next } = await api<{ garment: GarmentDTO }>(`/api/garments/${garment.id}`, {
        method: "PATCH",
        json: {
          category,
          attributes: { ...attrs, secondary_colors: toList(secondary), style_tags: toList(tags) },
        },
      });
      onSaved(next);
    });
  };

  /** Swap between the cleaned and the original photo; the tags are untouched. */
  const switchPhoto = () =>
    run("photo", async () => {
      const { garment: next } = await api<{ garment: GarmentDTO }>(`/api/garments/${garment.id}/photo`, {
        method: "POST",
        json: { mode: shown.photo === "clean" ? "original" : "clean" },
      });
      setShown(next);
      onPhotoChanged?.(next);
      setBusy(null);
    });

  const remove = () =>
    run("delete", async () => {
      await api(`/api/garments/${garment.id}`, { method: "DELETE" });
      onDeleted(garment.id);
    });

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="garment-editor-title"
      className="m-auto w-[min(100%-2rem,28rem)] rounded-2xl border border-line bg-card p-5 backdrop:bg-ink/40"
    >
      <form onSubmit={save} className="space-y-4">
        <div className="flex gap-4">
          <GarmentImage garment={shown} className="w-24 shrink-0" />
          <div>
            <h2 id="garment-editor-title" className="font-display text-xl font-semibold">
              Edit item
            </h2>
            <p className="mt-1 text-sm text-muted">{attrs.description}</p>
            <Button size="sm" variant="ghost" className="mt-1 -ml-3.5" loading={busy === "photo"} onClick={switchPhoto}>
              {busy === "photo" && shown.photo !== "clean"
                ? "Cleaning up… about 10 seconds"
                : shown.photo === "clean"
                  ? "Use original photo"
                  : "Clean up photo"}
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Input value={attrs.subtype} required maxLength={80} onChange={(e) => set("subtype", e.target.value)} />
          </Field>
          <Field label="Main colour">
            <Input value={attrs.primary_color} required maxLength={60} onChange={(e) => set("primary_color", e.target.value)} />
          </Field>
          <Field label="Other colours">
            <Input value={secondary} placeholder="comma separated" onChange={(e) => setSecondary(e.target.value)} />
          </Field>
          <Field label="Pattern">
            <Select value={attrs.pattern} onChange={(e) => set("pattern", e.target.value as GarmentAttributes["pattern"])}>
              {PATTERNS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </Field>
          <Field label="Fabric">
            <Input value={attrs.fabric} required maxLength={60} onChange={(e) => set("fabric", e.target.value)} />
          </Field>
          <Field label="Fit">
            <Select value={attrs.fit} onChange={(e) => set("fit", e.target.value as GarmentAttributes["fit"])}>
              {FITS.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </Select>
          </Field>
          <Field label="Formality">
            <Select value={attrs.formality} onChange={(e) => set("formality", Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} · {FORMALITY_LABELS[n]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Seasons</legend>
          <div className="flex flex-wrap gap-1.5">
            {SEASONS.map((s) => (
              <Chip
                key={s}
                selected={attrs.seasons.includes(s)}
                onClick={() =>
                  set("seasons", attrs.seasons.includes(s) ? attrs.seasons.filter((x) => x !== s) : [...attrs.seasons, s])
                }
              >
                {s}
              </Chip>
            ))}
          </div>
        </fieldset>
        <Field label="Style tags">
          <Input value={tags} placeholder="comma separated" onChange={(e) => setTags(e.target.value)} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">
              Delete this item?
              <Button size="sm" variant="danger" loading={busy === "delete"} onClick={remove}>
                Yes, delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                No
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button size="sm" type="submit" loading={busy === "save"}>
              Save
            </Button>
          </span>
        </div>
      </form>
    </dialog>
  );
}
