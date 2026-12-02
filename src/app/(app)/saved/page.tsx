"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { GarmentImage } from "@/components/garments";
import { Chip, Loading, Notice, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/fetcher";
import type { GarmentDTO, Outfit, RecommendationDTO } from "@/lib/schemas";

type Payload = { recommendations: RecommendationDTO[]; garments: GarmentDTO[] };

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

function OutfitRow({
  rec,
  outfit,
  garments,
}: {
  rec: RecommendationDTO;
  outfit: Outfit;
  garments: Map<string, GarmentDTO>;
}) {
  return (
    <li>
      <Link href={`/style/${rec.id}`} className="pressable block rounded-2xl border border-line bg-card p-3 hover:border-brand">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-brand uppercase">
            {rec.manual ? "Your mix" : rec.occasion} · {outfit.score}/100
          </span>
          <span className="text-xs text-muted">{day(rec.created_at)}</span>
        </span>
        <span className="mt-1 block font-medium">{outfit.verdict}</span>
        <span className="mt-2 flex gap-2">
          {outfit.item_ids.slice(0, 5).map((id) => (
            <GarmentImage key={id} garment={garments.get(id)} className="w-14" />
          ))}
        </span>
      </Link>
    </li>
  );
}

export default function SavedPage() {
  const { data, error, loading } = useApi<Payload>("/api/recommendations");
  const [tab, setTab] = useState<"saved" | "history">("saved");
  const garments = useMemo(() => new Map((data?.garments ?? []).map((g) => [g.id, g])), [data?.garments]);

  if (loading) return <Loading />;
  if (error || !data) return <Notice>{error}</Notice>;

  const saved = data.recommendations.flatMap((rec) =>
    rec.result.outfits
      .filter((o) => rec.feedback.some((f) => f.rank === o.rank && f.action === "save"))
      .map((outfit) => ({ rec, outfit })),
  );
  const history = data.recommendations.flatMap((rec) => (rec.result.outfits[0] ? [{ rec, outfit: rec.result.outfits[0] }] : []));
  const rows = tab === "saved" ? saved : history;

  return (
    <>
      <PageTitle title="Your outfits" />
      <div className="mb-4 flex gap-2" role="group" aria-label="Show">
        <Chip selected={tab === "saved"} onClick={() => setTab("saved")}>
          Saved ({saved.length})
        </Chip>
        <Chip selected={tab === "history"} onClick={() => setTab("history")}>
          History ({history.length})
        </Chip>
      </div>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">
          {tab === "saved" ? "Outfits you save will appear here." : "Your past suggestions will appear here."}{" "}
          <Link href="/style" className="font-medium text-brand underline">
            Style me
          </Link>
        </p>
      ) : (
        <ul className="stagger space-y-3">
          {rows.map(({ rec, outfit }) => (
            <OutfitRow key={`${rec.id}-${outfit.rank}`} rec={rec} outfit={outfit} garments={garments} />
          ))}
        </ul>
      )}
    </>
  );
}
