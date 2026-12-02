"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { LIMITS } from "@/lib/constants";
import { api, useApi } from "@/lib/fetcher";
import type { GarmentDTO, RecommendationDTO } from "@/lib/schemas";
import { OutfitCard } from "./outfit-card";
import { Button, Notice, PageTitle } from "./ui";
import { Skeleton } from "./visuals";

type Payload = {
  recommendation: RecommendationDTO;
  garments: GarmentDTO[];
  has_photo: boolean;
  photo_too_close: boolean;
  remaining_today: number;
  tryons_remaining_today: number;
};

function ResultSkeleton() {
  return (
    <div role="status" aria-label="Loading outfits" className="space-y-4">
      <Skeleton className="h-8 w-2/3" />
      {[0, 1].map((i) => (
        <div key={i} className="rounded-2xl border border-line bg-card p-5">
          <Skeleton className="h-6 w-3/4" />
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Skeleton className="aspect-square" />
            <Skeleton className="aspect-square" />
          </div>
          <Skeleton className="mt-4 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-5/6" />
        </div>
      ))}
    </div>
  );
}

export function Result() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, setData } = useApi<Payload>(`/api/recommendations/${id}`);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const garments = useMemo(() => new Map((data?.garments ?? []).map((g) => [g.id, g])), [data?.garments]);
  const tryonUsed = useCallback(
    () => setData((prev) => ({ ...prev, tryons_remaining_today: Math.max(0, prev.tryons_remaining_today - 1) })),
    [setData],
  );

  if (loading) return <ResultSkeleton />;
  if (error || !data) return <Notice>{error}</Notice>;

  const { recommendation: rec } = data;
  const { outfits, wardrobe_gap: gap } = rec.result;

  const different = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const { id: next } = await api<{ id: string }>("/api/recommendations", {
        method: "POST",
        json: { different_from: rec.id },
      });
      router.push(`/style/${next}`);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Could not get new outfits.");
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle
        title={rec.manual ? "Your mix" : `Outfits for ${rec.occasion}`}
        sub={[rec.weather && `${rec.weather} weather`, new Date(rec.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })]
          .filter(Boolean)
          .join(" · ")}
      />
      <div className="stagger space-y-4">
        {outfits.length === 0 && (
          <Notice tone="info">We could not build a good outfit for this from your wardrobe.</Notice>
        )}
        {outfits.map((outfit) => (
          <OutfitCard
            key={outfit.rank}
            manual={rec.manual}
            recommendationId={rec.id}
            outfit={outfit}
            garments={garments}
            feedback={rec.feedback}
            onFeedback={(feedback) => setData((prev) => ({ ...prev, recommendation: { ...prev.recommendation, feedback } }))}
            tryon={rec.tryons.find((t) => t.rank === outfit.rank)}
            hasPhoto={data.has_photo}
            photoTooClose={data.photo_too_close}
            tryonsRemaining={data.tryons_remaining_today}
            onTryonUsed={tryonUsed}
          />
        ))}
        {gap && (
          <Notice tone="info">
            <strong className="font-semibold">Wardrobe gap:</strong> {gap}
          </Notice>
        )}
        {failure && <Notice>{failure}</Notice>}
        {rec.manual ? (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/mix"
              className="pressable inline-flex min-h-11 items-center rounded-full border border-line bg-card px-5 font-medium hover:border-brand"
            >
              Build another
            </Link>
            <Link
              href="/style"
              className="pressable inline-flex min-h-11 items-center rounded-full px-5 font-medium text-brand hover:bg-brand-soft"
            >
              Ask the stylist
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" loading={busy} disabled={data.remaining_today <= 0} onClick={different}>
                {busy ? "Finding new outfits…" : "Show me different ones"}
              </Button>
              <Link
                href="/style"
                className="pressable inline-flex min-h-11 items-center rounded-full px-5 font-medium text-brand hover:bg-brand-soft"
              >
                New request
              </Link>
            </div>
            <p className="text-xs text-muted">
              {data.remaining_today} of {LIMITS.outfitRequestsPerDay} outfit requests left today.
            </p>
          </>
        )}
      </div>
    </>
  );
}
