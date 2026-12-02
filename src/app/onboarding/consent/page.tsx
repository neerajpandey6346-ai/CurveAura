"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Notice, PageTitle } from "@/components/ui";
import { api } from "@/lib/fetcher";

const POINTS = [
  ["What we use", "One waist-up photo of you, your height, and photos of your clothes."],
  ["What it is for", "Reading your colouring, tagging your clothes, choosing outfits, and making preview images of you in an outfit. Nothing else."],
  ["Who sees it", "Your photos are sent to third-party AI services (Google Gemini for analysis, a Hugging Face image model for previews) to do this. On their free tiers those services may use submitted content to improve their products."],
  ["What we never do", "No face recognition, no identity matching, no sharing with other users, no ads."],
  ["Your control", "Photos are stored privately. You can replace or delete your photo, any item, or your whole account at any time in Settings."],
];

export default function ConsentPage() {
  const router = useRouter();
  const [accepted, setAccepted] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/profile/consent", { method: "POST", json: { accepted, adult } });
      router.push("/onboarding/photo");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle title="Before you upload" sub="Step 1 of 3 · How your photos are used" />
      <Card>
        <dl className="space-y-3.5">
          {POINTS.map(([term, text]) => (
            <div key={term}>
              <dt className="text-sm font-semibold">{term}</dt>
              <dd className="text-sm text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="mt-5 space-y-3">
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          I agree to my photos being processed as described above.
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          I am 18 or older, and the photo I upload will be of me.
        </label>
        {error && <Notice>{error}</Notice>}
        <Button className="w-full" disabled={!accepted || !adult} loading={busy} onClick={submit}>
          Agree and continue
        </Button>
      </div>
    </>
  );
}
