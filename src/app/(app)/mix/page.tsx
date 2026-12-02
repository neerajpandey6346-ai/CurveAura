"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useProfile } from "@/components/app-shell";
import { GarmentImage, garmentName } from "@/components/garments";
import { Button, Chip, cx, Notice, PageTitle } from "@/components/ui";
import { GridSkeleton, ScoreRing, Swatch, useToast } from "@/components/visuals";
import { CATEGORY_LABELS, type Category } from "@/lib/constants";
import { api, useApi } from "@/lib/fetcher";
import type { GarmentDTO } from "@/lib/schemas";
import { scoreOutfit } from "@/lib/score";

type Selection = Partial<Record<Category, string>>;
const OPTIONAL: Category[] = ["outerwear", "footwear", "accessory"];

/** One swipeable row of garments; tapping the selected one again clears it when allowed. */
function Row({
  category,
  garments,
  selected,
  onSelect,
  optional,
}: {
  category: Category;
  garments: GarmentDTO[];
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
  optional?: boolean;
}) {
  if (garments.length === 0) return null;
  const current = garments.find((g) => g.id === selected);
  return (
    <section>
      <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
        {CATEGORY_LABELS[category]}
        {optional && <span className="font-normal text-muted">optional</span>}
        {current && (
          <span className="ml-auto flex min-w-0 items-center gap-1.5 font-normal text-muted">
            <Swatch name={current.attributes.primary_color} size="sm" />
            <span className="truncate capitalize">{garmentName(current)}</span>
          </span>
        )}
      </h2>
      <ul className="snap-row -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1">
        {garments.map((g) => {
          const on = g.id === selected;
          return (
            <li key={g.id} className="shrink-0">
              <button
                type="button"
                aria-pressed={on}
                aria-label={garmentName(g)}
                onClick={() => onSelect(on && optional ? undefined : g.id)}
                className={cx(
                  "relative block w-24 rounded-2xl border-2 bg-card p-1 transition-all",
                  on ? "border-brand shadow-md shadow-brand/15" : "border-transparent opacity-80 hover:opacity-100",
                )}
              >
                <GarmentImage garment={g} />
                {on && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-brand text-xs text-white"
                  >
                    ✓
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function MixPage() {
  const router = useRouter();
  const toast = useToast();
  const { profile } = useProfile();
  const { data, error, loading } = useApi<{ garments: GarmentDTO[] }>("/api/garments");
  const [sel, setSel] = useState<Selection>({});
  const [onePiece, setOnePiece] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const garments = useMemo(() => data?.garments ?? [], [data?.garments]);
  const of = useMemo(() => {
    const groups = new Map<Category, GarmentDTO[]>();
    for (const g of garments) groups.set(g.category, [...(groups.get(g.category) ?? []), g]);
    return (c: Category) => groups.get(c) ?? [];
  }, [garments]);
  const style = profile?.style_profile ?? null;

  const canSeparates = of("top").length > 0 && of("bottom").length > 0;
  const canOnePiece = of("one_piece").length > 0;
  // One-piece mode is a choice only when both kinds of outfit are possible.
  const onePieceMode = canSeparates ? canOnePiece && onePiece : true;
  const required: Category[] = onePieceMode ? ["one_piece"] : ["top", "bottom"];
  const chosen = [...required, ...OPTIONAL]
    .map((c) => garments.find((g) => g.id === sel[c]))
    .filter((g): g is GarmentDTO => Boolean(g));
  const complete = required.every((c) => sel[c]);
  const score = complete ? scoreOutfit(chosen, style) : null;

  if (loading) return <GridSkeleton />;
  if (error || !data) return <Notice>{error}</Notice>;

  if (!canSeparates && !canOnePiece) {
    return (
      <>
        <PageTitle title="Mix & match" />
        <Notice tone="info">
          Add at least one top and one bottom to start mixing.{" "}
          <Link href="/wardrobe" className="font-medium text-brand underline">
            Add clothes
          </Link>
        </Notice>
      </>
    );
  }

  const pick = (c: Category) => (id: string | undefined) => {
    setSel((s) => ({ ...s, [c]: id }));
    setFailure(null);
  };
  const random = (list: GarmentDTO[]) => list[Math.floor(Math.random() * list.length)]?.id;

  const shuffle = () =>
    setSel((s) => ({ ...s, ...Object.fromEntries(required.map((c) => [c, random(of(c))])) }));

  /** Tries every top with every bottom (keeping the chosen extras) and keeps the best. */
  const best = () => {
    const extras = OPTIONAL.map((c) => garments.find((g) => g.id === sel[c])).filter((g): g is GarmentDTO => Boolean(g));
    let top: { ids: Selection; total: number } | null = null;
    const consider = (ids: Selection, pieces: GarmentDTO[]) => {
      const total = scoreOutfit([...pieces, ...extras], style).total;
      if (!top || total > top.total) top = { ids, total };
    };
    if (onePieceMode) for (const d of of("one_piece")) consider({ one_piece: d.id }, [d]);
    else for (const t of of("top")) for (const b of of("bottom")) consider({ top: t.id, bottom: b.id }, [t, b]);
    const found = top as { ids: Selection; total: number } | null;
    if (found) {
      setSel((s) => ({ ...s, ...found.ids }));
      toast(`Best pair found: ${found.total}/100`);
    }
  };

  const save = async () => {
    setSaving(true);
    setFailure(null);
    try {
      const { id } = await api<{ id: string }>("/api/outfits", { method: "POST", json: { item_ids: chosen.map((g) => g.id) } });
      toast("Outfit created");
      router.push(`/style/${id}`);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Could not save.");
      setSaving(false);
    }
  };

  return (
    <>
      <PageTitle title="Mix & match" sub="Pick the pieces yourself. The score updates as you go." />

      <div className="sticky top-[3.75rem] z-20 -mx-2 mb-5 rounded-2xl border border-line bg-card/95 p-4 shadow-sm backdrop-blur">
        {score ? (
          <div className="rise">
            <div className="flex items-center gap-3">
              <ScoreRing score={score.total} label="Outfit score" />
              <div className="min-w-0">
                <p className="font-display text-lg leading-tight font-semibold">{score.verdict}</p>
                <p className="mt-0.5 text-sm text-muted">{score.tip}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-4 gap-2">
              {score.parts.map((p) => (
                <div key={p.label} title={p.note}>
                  <dt className="text-[11px] text-muted">{p.label}</dt>
                  <dd className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper">
                    <span
                      className={cx(
                        "block h-full rounded-full transition-[width] duration-500",
                        p.points / p.max >= 0.75 ? "bg-good" : p.points / p.max >= 0.5 ? "bg-brand" : "bg-warn",
                      )}
                      style={{ width: `${(p.points / p.max) * 100}%` }}
                    />
                    <span className="sr-only">
                      {p.points} of {p.max}. {p.note}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <p className="text-sm text-muted">
            Choose {onePieceMode ? "a one-piece" : "a top and a bottom"} to see the score, or let us start you off.
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={shuffle}>
            <span aria-hidden="true">🎲</span> Shuffle
          </Button>
          <Button size="sm" variant="secondary" onClick={best}>
            <span aria-hidden="true">✦</span> Find my best pair
          </Button>
          <Button size="sm" className="ml-auto" disabled={!complete} loading={saving} onClick={save}>
            Save outfit
          </Button>
        </div>
        {failure && (
          <div className="mt-3">
            <Notice>{failure}</Notice>
          </div>
        )}
      </div>

      <div className="space-y-5">
        {canSeparates && canOnePiece && (
          <div className="flex gap-2" role="group" aria-label="Outfit type">
            <Chip selected={!onePieceMode} onClick={() => setOnePiece(false)}>
              Top + bottom
            </Chip>
            <Chip selected={onePieceMode} onClick={() => setOnePiece(true)}>
              One-piece
            </Chip>
          </div>
        )}
        {required.map((c) => (
          <Row key={c} category={c} garments={of(c)} selected={sel[c]} onSelect={pick(c)} />
        ))}
        {OPTIONAL.map((c) => (
          <Row key={c} category={c} garments={of(c)} selected={sel[c]} onSelect={pick(c)} optional />
        ))}
      </div>
    </>
  );
}
