"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { GarmentPicker } from "@/components/garments";
import { Button, Chip, Loading, Notice, PageTitle } from "@/components/ui";
import { LIMITS, OCCASIONS, type Occasion } from "@/lib/constants";
import { api, useApi } from "@/lib/fetcher";
import type { GarmentDTO } from "@/lib/schemas";

const WEATHER = ["hot", "warm", "mild", "cold", "rainy"];

/** Home links here with ?occasion=office; a new value starts the form afresh. */
function StyleFromLink() {
  const wanted = useSearchParams().get("occasion");
  const occasion = OCCASIONS.find((o) => o === wanted) ?? null;
  return <StyleForm key={occasion ?? "none"} initialOccasion={occasion} />;
}

export default function StylePage() {
  // The query string is only known at request time, so its reader sits behind Suspense.
  return (
    <Suspense fallback={<Loading />}>
      <StyleFromLink />
    </Suspense>
  );
}

function StyleForm({ initialOccasion }: { initialOccasion: Occasion | null }) {
  const router = useRouter();
  const { data, error, loading } = useApi<{ garments: GarmentDTO[]; remaining_today: number }>("/api/recommendations");
  const [occasion, setOccasion] = useState<Occasion | null>(initialOccasion);
  const [weather, setWeather] = useState<string | null>(null);
  const [include, setInclude] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (error || !data) return <Notice>{error}</Notice>;

  const { garments, remaining_today: remaining } = data;
  const count = (c: string) => garments.filter((g) => g.category === c).length;
  const ready = count("top") >= 2 && count("bottom") >= 2;

  if (!ready) {
    return (
      <>
        <PageTitle title="Style me" />
        <Notice tone="info">
          You need at least 2 tops and 2 bottoms in your wardrobe first.{" "}
          <Link href="/wardrobe" className="font-medium text-brand underline">
            Add clothes
          </Link>
        </Notice>
      </>
    );
  }

  const submit = async () => {
    if (!occasion) return setFailure("Pick an occasion first.");
    setBusy(true);
    setFailure(null);
    try {
      const { id } = await api<{ id: string }>("/api/recommendations", {
        method: "POST",
        json: {
          occasion,
          weather: weather ?? undefined,
          must_include: include[0],
          exclude: exclude.filter((id) => id !== include[0]),
        },
      });
      router.push(`/style/${id}`);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Could not get outfits.");
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle
        title="Style me"
        sub={`${remaining} of ${LIMITS.outfitRequestsPerDay} requests left today`}
      />
      <div className="space-y-6">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">What is the occasion?</legend>
          <div className="flex flex-wrap gap-2">
            {OCCASIONS.map((o) => (
              <Chip key={o} selected={occasion === o} onClick={() => setOccasion(o)}>
                {o}
              </Chip>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">
            Weather <span className="font-normal text-muted">(optional)</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {WEATHER.map((w) => (
              <Chip key={w} selected={weather === w} onClick={() => setWeather(weather === w ? null : w)}>
                {w}
              </Chip>
            ))}
          </div>
        </fieldset>

        <section>
          <h2 className="mb-2 text-sm font-semibold">
            Build around one item <span className="font-normal text-muted">(optional)</span>
          </h2>
          <GarmentPicker label="Item to build around" garments={garments} selected={include} onChange={setInclude} />
        </section>

        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Leave items out <span className="font-normal text-muted">({exclude.length} selected)</span>
          </summary>
          <div className="mt-2">
            <GarmentPicker
              label="Items to leave out"
              multiple
              garments={garments.filter((g) => g.id !== include[0])}
              selected={exclude}
              onChange={setExclude}
            />
          </div>
        </details>

        {failure && <Notice>{failure}</Notice>}
        <Button className="w-full" loading={busy} disabled={remaining <= 0} onClick={submit}>
          {busy ? "Styling you… about 15 seconds" : remaining <= 0 ? "No requests left today" : "Style me"}
        </Button>
      </div>
    </>
  );
}
