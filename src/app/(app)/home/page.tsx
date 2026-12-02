"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useProfile } from "@/components/app-shell";
import { GarmentImage, garmentName } from "@/components/garments";
import { Card, Notice } from "@/components/ui";
import { ScoreRing, Skeleton, Swatch } from "@/components/visuals";
import { parseColor } from "@/lib/colors";
import { CATEGORY_LABELS, LIMITS, OCCASIONS, type Category } from "@/lib/constants";
import { useApi } from "@/lib/fetcher";
import type { GarmentDTO, RecommendationDTO } from "@/lib/schemas";

type Payload = { recommendations: RecommendationDTO[]; garments: GarmentDTO[]; remaining_today: number };

const OCCASION_ICON: Record<string, string> = {
  casual: "☕",
  office: "💼",
  party: "🎉",
  date: "🌹",
  wedding: "💍",
  travel: "✈️",
  gym: "🏃",
};

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
const subscribeNever = () => () => {};
/** The time of day is only known in the browser, so the prerendered page says "Hello". */
const useGreeting = () => useSyncExternalStore(subscribeNever, greeting, () => "Hello");

function Stat({ value, label, href }: { value: number; label: string; href: string }) {
  return (
    <Link href={href} className="pressable rounded-2xl border border-line bg-card px-3 py-3 text-center hover:border-brand">
      <span className="block font-display text-2xl font-semibold tabular-nums">{value}</span>
      <span className="text-xs text-muted">{label}</span>
    </Link>
  );
}

/** What the wardrobe is made of, and what it is missing, from the tags alone. */
function useInsights(garments: GarmentDTO[]) {
  return useMemo(() => {
    const count = (c: Category) => garments.filter((g) => g.category === c).length;

    const colours = new Map<string, { name: string; count: number }>();
    for (const g of garments) {
      const key = parseColor(g.attributes.primary_color).base ?? g.attributes.primary_color.toLowerCase();
      const entry = colours.get(key) ?? { name: key, count: 0 };
      entry.count++;
      colours.set(key, entry);
    }
    const palette = [...colours.values()].sort((a, b) => b.count - a.count);

    const tips: string[] = [];
    if (count("top") > 0 && count("bottom") > 0 && count("top") >= count("bottom") * 3) {
      tips.push(`You have ${count("top")} tops but only ${count("bottom")} bottom${count("bottom") === 1 ? "" : "s"}. One more bottom would unlock many new outfits.`);
    }
    if (garments.length >= 4 && count("footwear") === 0) tips.push("No shoes added yet. Add a pair or two so outfits can be finished.");
    if (garments.length >= 6 && count("outerwear") === 0) tips.push("No jackets or layers yet. One would help on cooler days.");
    const neutral = garments.filter((g) => parseColor(g.attributes.primary_color).neutral).length;
    if (garments.length >= 5 && neutral === garments.length) tips.push("Everything you own is a neutral. One accent colour from your palette would lift your outfits.");
    if (garments.length >= 5 && neutral <= garments.length * 0.2) tips.push("You have very few neutrals. A plain black, white, navy or beige piece makes bold colours easier to pair.");
    const unworn = garments.filter((g) => g.worn_count === 0).length;
    const worn = garments.filter((g) => (g.worn_count ?? 0) > 0);
    if (worn.length >= 3 && unworn >= 3) tips.push(`${unworn} items have never been in an outfit you wore. Try building around one in Mix.`);

    const mostWorn = [...worn].sort((a, b) => (b.worn_count ?? 0) - (a.worn_count ?? 0)).slice(0, 4);
    return { count, palette, tips, mostWorn };
  }, [garments]);
}

export default function HomePage() {
  const { profile } = useProfile();
  const hello = useGreeting();
  const { data, error, loading } = useApi<Payload>("/api/recommendations");
  const garments = useMemo(() => data?.garments ?? [], [data?.garments]);
  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  const { count, palette, tips, mostWorn } = useInsights(garments);

  if (error) return <Notice>{error}</Notice>;

  const recs = data?.recommendations ?? [];
  const feedback = recs.flatMap((r) => r.feedback);
  const latest = recs.find((r) => r.result.outfits.length > 0);
  const ready = count("top") >= 2 && count("bottom") >= 2;
  const style = profile?.style_profile;
  const maxColour = palette[0]?.count ?? 1;

  return (
    <div className="stagger space-y-5">
      <section className="hero rounded-3xl px-5 py-6 text-white shadow-lg shadow-brand/20">
        <p className="text-sm opacity-85">{hello}</p>
        <h1 className="mt-1 font-display text-3xl leading-tight font-semibold">What are you dressing for today?</h1>
        {loading ? (
          <Skeleton className="mt-4 h-10 w-full opacity-30" />
        ) : ready ? (
          <>
            <ul className="snap-row -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1">
              {OCCASIONS.map((o) => (
                <li key={o} className="shrink-0">
                  <Link
                    href={`/style?occasion=${o}`}
                    className="pressable flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-4 text-sm font-medium capitalize ring-1 ring-white/25 hover:bg-white/25"
                  >
                    <span aria-hidden="true">{OCCASION_ICON[o]}</span>
                    {o}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs opacity-80">
              {data?.remaining_today ?? 0} of {LIMITS.outfitRequestsPerDay} stylist requests left today
            </p>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm opacity-90">
              Add at least 2 tops and 2 bottoms and your stylist can get to work. You have {count("top")} and {count("bottom")}.
            </p>
            <Link
              href="/wardrobe"
              className="pressable mt-4 inline-flex min-h-11 items-center rounded-full bg-white px-5 font-medium text-brand"
            >
              Add clothes
            </Link>
          </>
        )}
      </section>

      <section aria-label="Your numbers" className="grid grid-cols-4 gap-2">
        <Stat value={garments.length} label="Items" href="/wardrobe" />
        <Stat value={recs.length} label="Outfits" href="/saved" />
        <Stat value={feedback.filter((f) => f.action === "save").length} label="Saved" href="/saved" />
        <Stat value={feedback.filter((f) => f.action === "worn").length} label="Worn" href="/saved" />
      </section>

      {style && (
        <Card>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">Your colours</h2>
            <Link href="/settings" className="text-xs font-medium text-brand underline-offset-2 hover:underline">
              Edit profile
            </Link>
          </div>
          <p className="mt-0.5 text-sm text-muted">
            <span className="capitalize">{style.skin_undertone}</span> undertone · {style.contrast} contrast
            {profile?.height_cm ? ` · ${profile.height_cm} cm` : ""}
          </p>
          <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Wear more of</h3>
          <ul className="flex flex-wrap gap-x-3 gap-y-3">
            {style.palette_best.map((c) => (
              <li key={c}>
                <Swatch name={c} size="lg" showName />
              </li>
            ))}
          </ul>
          {style.palette_avoid.length > 0 && (
            <>
              <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Go easy on</h3>
              <ul className="flex flex-wrap gap-x-4 gap-y-2">
                {style.palette_avoid.map((c) => (
                  <li key={c} className="flex items-center gap-1.5 text-sm text-muted capitalize">
                    <Swatch name={c} size="sm" />
                    {c}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {latest && (
        <Card>
          <div className="flex items-start gap-3">
            <ScoreRing score={latest.result.outfits[0].score} size={56} />
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-brand uppercase">
                Latest · {latest.manual ? "your mix" : latest.occasion}
              </p>
              <h2 className="font-display text-lg leading-snug font-semibold">{latest.result.outfits[0].verdict}</h2>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            {latest.result.outfits[0].item_ids.slice(0, 5).map((id) => (
              <GarmentImage key={id} garment={byId.get(id)} className="w-16" />
            ))}
          </div>
          <Link
            href={`/style/${latest.id}`}
            className="pressable mt-4 inline-flex min-h-10 items-center rounded-full border border-line px-4 text-sm font-medium hover:border-brand"
          >
            Open outfit
          </Link>
        </Card>
      )}

      {garments.length > 0 && (
        <Card>
          <h2 className="font-display text-lg font-semibold">Wardrobe at a glance</h2>
          <ul className="mt-3 space-y-2">
            {palette.slice(0, 6).map((c) => (
              <li key={c.name} className="flex items-center gap-2.5 text-sm">
                <Swatch name={c.name} size="sm" />
                <span className="w-20 shrink-0 truncate capitalize">{c.name}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper">
                  <span
                    className="block h-full rounded-full bg-brand/70"
                    style={{ width: `${(c.count / maxColour) * 100}%` }}
                  />
                </span>
                <span className="w-5 text-right text-muted tabular-nums">{c.count}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            {(Object.keys(CATEGORY_LABELS) as Category[])
              .filter((c) => count(c) > 0)
              .map((c) => `${count(c)} ${CATEGORY_LABELS[c].toLowerCase()}${count(c) === 1 ? "" : "s"}`)
              .join(" · ")}
          </p>
          {tips.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-line pt-4">
              {tips.slice(0, 3).map((tip) => (
                <li key={tip} className="flex gap-2 text-sm">
                  <span aria-hidden="true" className="text-brand">
                    ✦
                  </span>
                  {tip}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {mostWorn.length > 0 && (
        <Card>
          <h2 className="font-display text-lg font-semibold">Most worn</h2>
          <ul className="mt-3 grid grid-cols-4 gap-2">
            {mostWorn.map((g) => (
              <li key={g.id}>
                <GarmentImage garment={g} />
                <p className="mt-1 truncate text-xs capitalize">{garmentName(g)}</p>
                <p className="text-xs text-muted">Worn {g.worn_count}×</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {ready && (
        <Link
          href="/mix"
          className="pressable flex items-center justify-between rounded-2xl border border-line bg-card px-5 py-4 hover:border-brand"
        >
          <span>
            <span className="block font-display text-lg font-semibold">Mix &amp; match</span>
            <span className="text-sm text-muted">Build an outfit yourself and see how it scores</span>
          </span>
          <span aria-hidden="true" className="text-2xl text-brand">
            →
          </span>
        </Link>
      )}
    </div>
  );
}
