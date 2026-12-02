"use client";

import { useState } from "react";
import { useProfile } from "@/components/app-shell";
import { PhotoHeightForm, ProfileEditor } from "@/components/profile";
import { Button, Card, Input, Notice, PageTitle } from "@/components/ui";
import { api } from "@/lib/fetcher";
import { photoTooCloseForTryOn, type ProfileDTO } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";

export default function SettingsPage() {
  const { profile, setProfile } = useProfile();
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState<"photo" | "signout" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [photoVersion, setPhotoVersion] = useState(0);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };

  const deletePhoto = () =>
    run("photo", async () => {
      const { profile: next } = await api<{ profile: ProfileDTO }>("/api/profile/photo", { method: "DELETE" });
      setProfile(next);
    });

  const signOut = () =>
    run("signout", async () => {
      await createClient().auth.signOut();
      window.location.assign("/login");
    });

  const deleteAccount = () =>
    run("delete", async () => {
      await api("/api/account", { method: "DELETE" });
      await createClient().auth.signOut().catch(() => {});
      window.location.assign("/");
    });

  if (!profile) return null; // the shell shows the loading state

  return (
    <>
      <PageTitle title="Settings" sub={profile.email ?? undefined} />
      <div className="space-y-5">
        <Card>
          <h2 className="mb-3 font-display text-lg font-semibold">Your photo</h2>
          {replacing ? (
            <>
              <PhotoHeightForm
                initialHeight={profile.height_cm}
                submitLabel="Replace photo"
                onDone={(next) => {
                  setProfile(next);
                  setPhotoVersion((v) => v + 1);
                  setReplacing(false);
                }}
              />
              <Button variant="ghost" className="mt-2 w-full" onClick={() => setReplacing(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-4">
              <div className="aspect-[3/4] w-24 shrink-0 overflow-hidden rounded-xl bg-brand-soft">
                {profile.photo_url ? (
                  <img src={profile.photo_url} alt="Your profile photo" className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center p-2 text-center text-xs text-muted">No photo stored</span>
                )}
              </div>
              <div className="space-y-2">
                {photoTooCloseForTryOn(profile.style_profile) && (
                  <Notice tone="info">
                    This photo is a close-up, so outfit previews are switched off. Use a full-length photo to preview
                    whole outfits.
                  </Notice>
                )}
                {profile.style_profile?.photo_framing === "waist_up" && (
                  <p className="text-sm text-muted">
                    Previews from this photo show tops only. Use a full-length photo to see trousers and skirts too.
                  </p>
                )}
                <p className="text-sm text-muted">
                  Replacing your photo re-reads your colouring and clears earlier preview images.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setReplacing(true)}>
                    {profile.photo_url ? "Replace" : "Add photo"}
                  </Button>
                  {profile.photo_url && (
                    <Button size="sm" variant="ghost" loading={busy === "photo"} onClick={deletePhoto}>
                      Delete photo
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>

        {profile.style_profile && (
          <Card>
            <h2 className="mb-3 font-display text-lg font-semibold">Style profile</h2>
            <ProfileEditor
              key={photoVersion}
              profile={{ ...profile, style_profile: profile.style_profile }}
              submitLabel="Save changes"
              onSaved={setProfile}
            />
          </Card>
        )}

        {error && <Notice>{error}</Notice>}

        <Card>
          <h2 className="mb-3 font-display text-lg font-semibold">Account</h2>
          <Button variant="secondary" loading={busy === "signout"} onClick={signOut}>
            Sign out
          </Button>
          <div className="mt-5 border-t border-line pt-5">
            <h3 className="font-medium text-bad">Delete account</h3>
            <p className="mt-1 text-sm text-muted">
              Permanently removes your photos, wardrobe, outfits and account. This cannot be undone.
            </p>
            <label className="mt-3 block text-sm">
              Type DELETE to confirm
              <Input className="mt-1.5" value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
            </label>
            <Button
              variant="danger"
              className="mt-3"
              disabled={confirm !== "DELETE"}
              loading={busy === "delete"}
              onClick={deleteAccount}
            >
              Delete my account
            </Button>
          </div>
        </Card>
      </div>
    </>
  );
}
