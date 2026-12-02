"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PhotoHeightForm } from "@/components/profile";
import { Loading, Notice, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/fetcher";
import type { ProfileDTO } from "@/lib/schemas";

export default function PhotoPage() {
  const router = useRouter();
  const { data, error, loading } = useApi<{ profile: ProfileDTO }>("/api/profile");
  const needsConsent = data && !data.profile.consent_at;

  useEffect(() => {
    if (needsConsent) router.replace("/onboarding/consent");
  }, [needsConsent, router]);

  if (loading || needsConsent) return <Loading />;
  if (error || !data) return <Notice>{error}</Notice>;
  return (
    <>
      <PageTitle title="Your photo and height" sub="Step 2 of 3 · So outfits suit your colouring and proportions, and so we can show them on you" />
      <PhotoHeightForm
        initialHeight={data.profile.height_cm}
        submitLabel="Analyse my photo"
        onDone={() => router.push("/onboarding/profile")}
      />
    </>
  );
}
