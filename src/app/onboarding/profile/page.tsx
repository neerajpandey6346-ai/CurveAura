"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect } from "react";
import { ProfileEditor } from "@/components/profile";
import { Loading, Notice, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/fetcher";
import { photoTooCloseForTryOn, type ProfileDTO } from "@/lib/schemas";

export default function ProfilePage() {
  const router = useRouter();
  const { data, error, loading } = useApi<{ profile: ProfileDTO }>("/api/profile");
  const style = data?.profile.style_profile;
  const needsPhoto = data && !style;

  useEffect(() => {
    if (needsPhoto) router.replace("/onboarding/photo");
  }, [needsPhoto, router]);

  if (loading || needsPhoto) return <Loading />;
  if (error || !data || !style) return <Notice>{error}</Notice>;
  return (
    <>
      <PageTitle
        title="Your style profile"
        sub="Step 3 of 3 · This is what we read from your photo. Correct anything that looks off."
      />
      {style.notes && (
        <div className="mb-5">
          <Notice tone="info">{style.notes}</Notice>
        </div>
      )}
      {photoTooCloseForTryOn(style) && (
        <div className="mb-5">
          <Notice tone="info">
            Your photo is a close-up. It is fine for reading your colouring, but &ldquo;See it on me&rdquo; previews need
            a full-length photo (or at least head to waist).{" "}
            <Link href="/onboarding/photo" className="font-medium text-brand underline">
              Retake it now
            </Link>{" "}
            or change it later in Settings.
          </Notice>
        </div>
      )}
      <ProfileEditor
        profile={{ ...data.profile, style_profile: style }}
        submitLabel="Looks right, continue"
        onSaved={() => router.push("/home")}
      />
    </>
  );
}
