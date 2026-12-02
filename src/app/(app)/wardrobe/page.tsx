"use client";

import Link from "next/link";
import { useRef, useState, type DragEvent } from "react";
import { GarmentEditor, GarmentImage, garmentName } from "@/components/garments";
import { Chip, cx, Input, Notice, PageTitle, Select, Spinner } from "@/components/ui";
import { GridSkeleton, Swatch, useToast } from "@/components/visuals";
import { CATEGORIES, CATEGORY_LABELS, LIMITS, type Category } from "@/lib/constants";
import { api, useApi } from "@/lib/fetcher";
import { ACCEPTED_IMAGES, compressImage } from "@/lib/image-client";
import type { GarmentDTO } from "@/lib/schemas";

type Upload = { key: string; name: string; preview: string; status: "working" | "error"; error?: string };
type Sort = "newest" | "most-worn" | "least-worn" | "colour" | "formal";

const PARALLEL = 3;

const SORTS: Record<Sort, { label: string; compare: (a: GarmentDTO, b: GarmentDTO) => number }> = {
  newest: { label: "Newest first", compare: (a, b) => b.created_at.localeCompare(a.created_at) },
  "most-worn": { label: "Most worn", compare: (a, b) => (b.worn_count ?? 0) - (a.worn_count ?? 0) },
  "least-worn": { label: "Least worn", compare: (a, b) => (a.worn_count ?? 0) - (b.worn_count ?? 0) },
  colour: { label: "By colour", compare: (a, b) => a.attributes.primary_color.localeCompare(b.attributes.primary_color) },
  formal: { label: "Most formal", compare: (a, b) => b.attributes.formality - a.attributes.formality },
};

/** Everything about a garment a person might type to find it. */
const haystack = (g: GarmentDTO) =>
  [
    CATEGORY_LABELS[g.category],
    g.attributes.subtype,
    g.attributes.primary_color,
    ...g.attributes.secondary_colors,
    g.attributes.pattern,
    g.attributes.fabric,
    ...g.attributes.style_tags,
    ...g.attributes.seasons,
  ]
    .join(" ")
    .toLowerCase();

export default function WardrobePage() {
  const toast = useToast();
  const { data, error, loading, setData } = useApi<{ garments: GarmentDTO[] }>("/api/garments");
  const [filter, setFilter] = useState<Category | "all">("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [editing, setEditing] = useState<GarmentDTO | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tidying, setTidying] = useState<{ done: number; total: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const garments = data?.garments ?? [];
  const count = (c: Category) => garments.filter((g) => g.category === c).length;
  const ready = count("top") >= 2 && count("bottom") >= 2;
  const working = uploads.filter((u) => u.status === "working").length;

  /** Compress, upload and tag one photo; its card shows the progress. */
  const uploadOne = async (file: File, key: string) => {
    try {
      const form = new FormData();
      form.set("photo", await compressImage(file), "garment.jpg");
      const { garment } = await api<{ garment: GarmentDTO }>("/api/garments", { method: "POST", body: form });
      setData((prev) => ({ garments: [{ ...garment, worn_count: 0 }, ...prev.garments] }));
      setUploads((list) => list.filter((u) => u.key !== key));
      toast(`Added: ${garmentName(garment)}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setUploads((list) => list.map((u) => (u.key === key ? { ...u, status: "error", error: message } : u)));
    }
  };

  const addFiles = async (chosen: File[]) => {
    const files = chosen.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (!files.length) return;
    setNotice(null);
    const room = LIMITS.garmentsPerAccount - garments.length - working;
    const batch = files.slice(0, Math.min(LIMITS.garmentsPerBatch, Math.max(0, room)));
    if (batch.length < files.length) {
      setNotice(
        room <= 0
          ? `Your wardrobe is full (${LIMITS.garmentsPerAccount} items).`
          : `Only ${batch.length} of ${files.length} photos were added: up to ${LIMITS.garmentsPerBatch} at a time, ${LIMITS.garmentsPerAccount} in total.`,
      );
    }
    const queue = batch.map((file, i) => ({ file, key: `${Date.now()}-${i}` }));
    setUploads((list) => [
      ...queue.map(({ file, key }) => ({
        key,
        name: file.name,
        preview: URL.createObjectURL(file),
        status: "working" as const,
      })),
      ...list,
    ]);
    // A few at a time: fast enough, and gentle on the free AI quota.
    const pending = [...queue];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let next = pending.shift(); next; next = pending.shift()) await uploadOne(next.file, next.key);
      }),
    );
  };

  /** Cleans up every photo that is still as-uploaded, one after another. */
  const tidyAll = async () => {
    const todo = garments.filter((g) => g.photo === "original");
    let failed = 0;
    setTidying({ done: 0, total: todo.length });
    for (const [i, g] of todo.entries()) {
      try {
        const { garment } = await api<{ garment: GarmentDTO }>(`/api/garments/${g.id}/photo`, {
          method: "POST",
          json: { mode: "clean" },
        });
        setData((prev) => ({ garments: prev.garments.map((x) => (x.id === garment.id ? garment : x)) }));
      } catch {
        failed++; // that photo stays as it was
      }
      setTidying({ done: i + 1, total: todo.length });
    }
    setTidying(null);
    toast(
      failed === 0
        ? `Tidied ${todo.length} photo${todo.length === 1 ? "" : "s"}`
        : `Tidied ${todo.length - failed} of ${todo.length}; the rest were left as they were`,
      failed === todo.length ? "error" : "good",
    );
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles([...e.dataTransfer.files]);
  };

  if (loading) return <GridSkeleton />;
  if (error || !data) return <Notice>{error}</Notice>;

  const untidy = garments.filter((g) => g.photo === "original").length;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = garments
    .filter((g) => filter === "all" || g.category === filter)
    .filter((g) => words.every((w) => haystack(g).includes(w)))
    .sort(SORTS[sort].compare);

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cx("rounded-3xl transition-shadow", dragging && "ring-2 ring-brand ring-offset-8 ring-offset-paper")}
    >
      <PageTitle
        title="Your wardrobe"
        sub={`${garments.length} of ${LIMITS.garmentsPerAccount} items`}
        action={
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-brand px-5 font-medium text-white hover:bg-brand-dark"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              +
            </span>
            Add clothes
          </button>
        }
      />
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGES}
        multiple
        className="sr-only"
        aria-label="Add photos of your clothes"
        onChange={(e) => {
          addFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />

      <div className="mb-4 space-y-3">
        {dragging && <Notice tone="info">Drop your photos to add them.</Notice>}
        {ready ? (
          <div className="grid grid-cols-2 gap-2">
            <Link href="/style" className="pressable hero rounded-2xl px-4 py-3.5 text-white shadow-md shadow-brand/20">
              <span className="block font-display text-lg font-semibold">Style me</span>
              <span className="text-xs opacity-90">Three outfits from your stylist</span>
            </Link>
            <Link href="/mix" className="pressable rounded-2xl border border-line bg-card px-4 py-3.5 hover:border-brand">
              <span className="block font-display text-lg font-semibold">Mix &amp; match</span>
              <span className="text-xs text-muted">Build one yourself</span>
            </Link>
          </div>
        ) : (
          <Notice tone="info">
            Add at least 2 tops and 2 bottoms to get outfit ideas. You have {count("top")} top{count("top") === 1 ? "" : "s"} and{" "}
            {count("bottom")} bottom{count("bottom") === 1 ? "" : "s"}. One item per photo, laid flat or on a hanger. You can
            also drag photos onto this page.
          </Notice>
        )}
        {notice && <Notice tone="info">{notice}</Notice>}
        <p className="sr-only" role="status">
          {working > 0 ? `Tagging ${working} photo${working === 1 ? "" : "s"}` : ""}
        </p>
      </div>

      {garments.length > 0 && (
        <div className="mb-4 space-y-3">
          <div className="flex gap-2">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search: blue, cotton, shirt…"
              aria-label="Search your wardrobe"
            />
            {/* The wrapper sets the width: the control itself is always full-width. */}
            <div className="w-36 shrink-0">
            <Select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Sort by"
              className="normal-case"
            >
              {(Object.keys(SORTS) as Sort[]).map((s) => (
                <option key={s} value={s}>
                  {SORTS[s].label}
                </option>
              ))}
            </Select>
            </div>
          </div>
          {(untidy > 0 || tidying) && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-brand-soft px-3.5 py-2.5 text-sm">
              {tidying ? (
                <span role="status" className="flex items-center gap-2">
                  <Spinner /> Tidying photo {Math.min(tidying.done + 1, tidying.total)} of {tidying.total}…
                </span>
              ) : (
                <>
                  <span>
                    {untidy} photo{untidy === 1 ? " has" : "s have"} the original background.
                  </span>
                  <button type="button" onClick={tidyAll} className="shrink-0 font-semibold text-brand underline">
                    Tidy {untidy === 1 ? "it" : "them"} up
                  </button>
                </>
              )}
            </div>
          )}
          <div className="snap-row -mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1" role="group" aria-label="Filter by category">
            <Chip selected={filter === "all"} onClick={() => setFilter("all")}>
              All
            </Chip>
            {CATEGORIES.filter((c) => count(c) > 0).map((c) => (
              <Chip key={c} selected={filter === c} onClick={() => setFilter(c)}>
                {CATEGORY_LABELS[c]} ({count(c)})
              </Chip>
            ))}
          </div>
        </div>
      )}

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {uploads.map((u) => (
          <li key={u.key} className="rise rounded-2xl border border-line bg-card p-2">
            <div className="relative aspect-square overflow-hidden rounded-xl bg-brand-soft">
              <img src={u.preview} alt="" className="size-full object-cover opacity-60" />
              {u.status === "working" && (
                <span className="absolute inset-0 flex items-center justify-center gap-2 text-sm font-medium text-brand">
                  <Spinner /> Tagging and tidying…
                </span>
              )}
            </div>
            {u.status === "error" ? (
              <div className="px-1 pt-2">
                <p role="alert" className="text-xs text-bad">
                  {u.error}
                </p>
                <button
                  type="button"
                  className="mt-1 text-xs font-medium text-brand underline"
                  onClick={() => setUploads((list) => list.filter((x) => x.key !== u.key))}
                >
                  Dismiss
                </button>
              </div>
            ) : (
              <p className="truncate px-1 pt-2 text-xs text-muted">{u.name}</p>
            )}
          </li>
        ))}
        {shown.map((g) => (
          <li key={g.id} className="rise">
            <button
              type="button"
              onClick={() => setEditing(g)}
              className="relative block w-full rounded-2xl border border-line bg-card p-2 text-left hover:border-brand hover:shadow-md hover:shadow-brand/10"
            >
              <GarmentImage garment={g} />
              {(g.worn_count ?? 0) > 0 && (
                <span className="absolute top-3.5 right-3.5 rounded-full bg-ink/70 px-2 py-0.5 text-[11px] font-medium text-white">
                  Worn {g.worn_count}×
                </span>
              )}
              <span className="flex items-center gap-1.5 px-1 pt-2">
                <Swatch name={g.attributes.primary_color} size="sm" />
                <span className="truncate text-sm font-medium capitalize">{garmentName(g)}</span>
              </span>
              <span className="block truncate px-1 text-xs text-muted capitalize">
                {CATEGORY_LABELS[g.category]} · {g.attributes.pattern} · {g.attributes.fabric}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {garments.length === 0 && uploads.length === 0 && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="mt-2 flex w-full flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-brand/40 bg-brand-soft/50 px-6 py-12 text-center hover:border-brand"
        >
          <span aria-hidden="true" className="text-4xl">
            👕
          </span>
          <span className="font-display text-lg font-semibold">Start your wardrobe</span>
          <span className="max-w-xs text-sm text-muted">
            Tap to choose photos, or drag them here. One item per photo: tops, bottoms, dresses, shoes and jackets.
          </span>
        </button>
      )}
      {garments.length > 0 && shown.length === 0 && uploads.length === 0 && (
        <p className="py-10 text-center text-sm text-muted">
          Nothing matches.{" "}
          <button
            type="button"
            className="font-medium text-brand underline"
            onClick={() => {
              setQuery("");
              setFilter("all");
            }}
          >
            Clear search
          </button>
        </p>
      )}

      {editing && (
        <GarmentEditor
          key={editing.id}
          garment={editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setData((prev) => ({
              garments: prev.garments.map((g) => (g.id === next.id ? { ...next, worn_count: g.worn_count } : g)),
            }));
            setEditing(null);
            toast("Changes saved");
          }}
          onPhotoChanged={(next) =>
            setData((prev) => ({ garments: prev.garments.map((g) => (g.id === next.id ? next : g)) }))
          }
          onDeleted={(id) => {
            setData((prev) => ({ garments: prev.garments.filter((g) => g.id !== id) }));
            setEditing(null);
            toast("Item deleted");
          }}
        />
      )}
    </div>
  );
}
