"use client";

import { useEffect, useState } from "react";
import { CATEGORY_LABELS } from "@/lib/constants";
import { api } from "@/lib/fetcher";
import Link from "next/link";
import { TRYON_PHOTO_HINT, type FeedbackDTO, type GarmentDTO, type Outfit, type TryOnDTO } from "@/lib/schemas";
import { useProfile } from "./app-shell";
import { GarmentImage, garmentName } from "./garments";
import { Button, Card, Chip, cx, Notice, Spinner } from "./ui";
import { CompareSlider, ScoreRing, Swatch, useToast } from "./visuals";

const DISLIKE_REASONS = ["Colours clash", "Not my style", "Too formal", "Too casual", "Wrong for the weather", "Other"];
const POLL_MS = 3000;

type Action = FeedbackDTO["action"];

function ActionButton({
  on,
  label,
  onLabel,
  icon,
  ...rest
}: { on: boolean; label: string; onLabel: string; icon: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      {...rest}
      className={cx(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors disabled:opacity-55",
        on ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line bg-card hover:border-brand",
      )}
    >
      <span aria-hidden="true">{icon}</span>
      {on ? onLabel : label}
    </button>
  );
}

/** "See it on me": starts the try-on job and polls until the image is ready. */
function TryOn({
  recommendationId,
  rank,
  initial,
  hasPhoto,
  photoTooClose,
  remaining,
  onUsed,
  garments,
}: {
  garments: Map<string, GarmentDTO>;
  recommendationId: string;
  rank: number;
  initial: TryOnDTO | undefined;
  hasPhoto: boolean;
  photoTooClose: boolean;
  remaining: number;
  onUsed: () => void;
}) {
  const { profile } = useProfile();
  const [tryon, setTryon] = useState<TryOnDTO | null>(initial ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processingId = tryon?.status === "processing" ? tryon.id : null;

  useEffect(() => {
    if (!processingId) return;
    const timer = setInterval(async () => {
      try {
        const { tryon: next } = await api<{ tryon: TryOnDTO }>(`/api/tryon/${processingId}`);
        if (next.status !== "processing") {
          setTryon(next);
          if (next.status === "ready") onUsed();
        }
      } catch {
        // A failed poll is retried on the next tick.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [processingId, onUsed]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { tryon: next } = await api<{ tryon: TryOnDTO }>(`/api/recommendations/${recommendationId}/tryon`, {
        method: "POST",
        json: { rank },
      });
      setTryon(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the image.");
    } finally {
      setBusy(false);
    }
  };

  if (tryon?.status === "ready" && tryon.url) {
    const shown = tryon.garment_ids.map((id) => garments.get(id)?.category);
    const wholeOutfit = shown.includes("one_piece") || (shown.includes("bottom") && shown.length > 1);
    return (
      <figure className="rise overflow-hidden rounded-xl border border-line">
        {profile?.photo_url ? (
          <CompareSlider
            before={profile.photo_url}
            beforeAlt="Your photo"
            after={tryon.url}
            afterAlt={`AI-generated preview of you wearing ${wholeOutfit ? "this outfit" : "this outfit's top"}`}
          />
        ) : (
          <img
            src={tryon.url}
            alt={`AI-generated preview of you wearing ${wholeOutfit ? "this outfit" : "this outfit's top"}`}
            className="w-full"
          />
        )}
        <figcaption className="bg-brand-soft px-3 py-2 text-xs text-muted">
          <strong className="font-semibold text-ink">AI-generated preview.</strong>{" "}
          {profile?.photo_url && "Drag the handle to compare with your photo. "}
          {wholeOutfit ? (
            "Shoes, layers and accessories are not rendered. Fit and colour are approximate."
          ) : (
            <>
              Shows the top only. For the whole outfit, use a full-length photo in{" "}
              <Link href="/settings" className="font-medium text-brand underline">
                Settings
              </Link>
              . Fit and colour are approximate.
            </>
          )}
        </figcaption>
      </figure>
    );
  }
  if (tryon?.status === "processing") {
    return (
      <p role="status" className="flex items-center gap-2 rounded-xl bg-brand-soft px-3.5 py-3 text-sm">
        <Spinner /> Creating your preview. This can take a few minutes; you can leave this page and come back.
      </p>
    );
  }
  const failed = tryon?.status === "failed" ? (tryon.error ?? "The image could not be generated.") : error;
  return (
    <div className="space-y-2">
      {failed && <Notice>{failed}</Notice>}
      {!hasPhoto ? (
        <p className="text-xs text-muted">Add your photo in Settings to see outfits on you.</p>
      ) : photoTooClose ? (
        <p className="rounded-xl bg-brand-soft px-3.5 py-2.5 text-sm">
          {TRYON_PHOTO_HINT}{" "}
          <Link href="/settings" className="font-medium text-brand underline">
            Open Settings
          </Link>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" loading={busy} disabled={remaining <= 0} onClick={start}>
            {failed ? "Try again" : "See it on me"}
          </Button>
          <span className="text-xs text-muted">
            {remaining > 0 ? `${remaining} preview${remaining === 1 ? "" : "s"} left today` : "No previews left today"}
          </span>
        </div>
      )}
    </div>
  );
}

export function OutfitCard({
  recommendationId,
  outfit,
  garments,
  feedback,
  onFeedback,
  tryon,
  hasPhoto,
  photoTooClose,
  tryonsRemaining,
  onTryonUsed,
  manual,
}: {
  manual?: boolean;
  recommendationId: string;
  outfit: Outfit;
  garments: Map<string, GarmentDTO>;
  feedback: FeedbackDTO[];
  onFeedback: (all: FeedbackDTO[]) => void;
  tryon: TryOnDTO | undefined;
  hasPhoto: boolean;
  photoTooClose: boolean;
  tryonsRemaining: number;
  onTryonUsed: () => void;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<Action | null>(null);
  const [askReason, setAskReason] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = feedback.filter((f) => f.rank === outfit.rank);
  const has = (a: Action) => mine.some((f) => f.action === a);

  const send = async (action: Action, reason?: string) => {
    setPending(action);
    setError(null);
    try {
      const { feedback: all } = await api<{ feedback: FeedbackDTO[] }>(
        `/api/recommendations/${recommendationId}/feedback`,
        { method: "POST", json: { rank: outfit.rank, action, reason } },
      );
      onFeedback(all);
      setAskReason(false);
      const on = all.some((f) => f.rank === outfit.rank && f.action === action);
      const words: Record<Action, [string, string]> = {
        like: ["Liked. Your stylist will lean this way.", "Like removed"],
        dislike: ["Noted. Your stylist will steer away from this.", "Dislike removed"],
        save: ["Saved to your outfits", "Removed from saved"],
        worn: ["Marked as worn", "Unmarked"],
      };
      toast(words[action][on ? 0 : 1]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setPending(null);
    }
  };

  return (
    <Card>
      <article aria-label={`Outfit ${outfit.rank}`} className="space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-brand uppercase">
              {manual ? "Your mix" : outfit.rank === 1 ? "Best match" : `Option ${outfit.rank}`}
            </p>
            <h2 className="font-display text-xl leading-snug font-semibold">{outfit.verdict}</h2>
          </div>
          <ScoreRing score={outfit.score} size={58} />
        </header>

        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {outfit.item_ids.map((id) => {
            const g = garments.get(id);
            return (
              <li key={id}>
                <GarmentImage garment={g} />
                <p className="mt-1 flex items-center gap-1 text-xs text-muted capitalize">
                  {g && <Swatch name={g.attributes.primary_color} size="sm" />}
                  <span className="truncate">{g ? `${CATEGORY_LABELS[g.category]} · ${garmentName(g)}` : "Removed"}</span>
                </p>
              </li>
            );
          })}
        </ul>

        <ul className="list-disc space-y-1 pl-5 text-sm">
          {outfit.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <p className="rounded-xl bg-paper px-3.5 py-2.5 text-sm">
          <strong className="font-semibold">Tip:</strong> {outfit.tip}
        </p>

        <TryOn
          recommendationId={recommendationId}
          rank={outfit.rank}
          initial={tryon}
          hasPhoto={hasPhoto}
          photoTooClose={photoTooClose}
          garments={garments}
          remaining={tryonsRemaining}
          onUsed={onTryonUsed}
        />

        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <ActionButton on={has("like")} label="Like" onLabel="Liked" icon="♥" disabled={pending !== null} onClick={() => send("like")} />
          <ActionButton
            on={has("dislike")}
            label="Dislike"
            onLabel="Disliked"
            icon="✕"
            disabled={pending !== null}
            aria-expanded={askReason}
            onClick={() => (has("dislike") ? send("dislike") : setAskReason((v) => !v))}
          />
          <ActionButton on={has("save")} label="Save" onLabel="Saved" icon="★" disabled={pending !== null} onClick={() => send("save")} />
          <ActionButton on={has("worn")} label="I wore this" onLabel="Worn" icon="✓" disabled={pending !== null} onClick={() => send("worn")} />
        </div>
        {askReason && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">What was wrong with it?</legend>
            <div className="flex flex-wrap gap-1.5">
              {DISLIKE_REASONS.map((reason) => (
                <Chip key={reason} disabled={pending !== null} onClick={() => send("dislike", reason)}>
                  {reason}
                </Chip>
              ))}
            </div>
          </fieldset>
        )}
        {error && <Notice>{error}</Notice>}
      </article>
    </Card>
  );
}
