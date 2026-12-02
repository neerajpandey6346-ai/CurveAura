"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, type ReactNode } from "react";
import { useApi } from "@/lib/fetcher";
import type { ProfileDTO } from "@/lib/schemas";
import { cx, Loading, Notice } from "./ui";
import { ToastProvider } from "./visuals";

type ProfileContextValue = { profile: ProfileDTO | null; setProfile: (p: ProfileDTO) => void };
const ProfileContext = createContext<ProfileContextValue | null>(null);

/** The signed-in user's profile; `profile` is null until it has loaded. */
export function useProfile() {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("useProfile must be used inside AppShell");
  return value;
}

const TABS = [
  { href: "/home", label: "Home", icon: "M4 11l8-7 8 7v9h-5v-6H9v6H4z" },
  { href: "/wardrobe", label: "Wardrobe", icon: "M6 3h12l2 6-4 1v11H8V10L4 9z" },
  { href: "/style", label: "Style me", icon: "M12 3l2.2 5.6L20 9.3l-4.4 3.9L17 19l-5-3-5 3 1.4-5.8L4 9.3l5.8-.7z" },
  { href: "/mix", label: "Mix", icon: "M4 7h10m4 0h2M4 17h2m4 0h10M14 4v6M8 14v6" },
  { href: "/saved", label: "Saved", icon: "M7 3h10v18l-5-4-5 4z" },
];

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function Tabs() {
  const pathname = usePathname();
  return (
    <ul className="mx-auto flex max-w-2xl px-1">
      {TABS.map((tab) => {
        const active = isActive(pathname, tab.href);
        return (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "pressable flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px]",
                active ? "font-semibold text-brand" : "text-muted hover:text-ink",
              )}
            >
              <span className={cx("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-brand-soft")}>
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                  <path d={tab.icon} />
                </svg>
              </span>
              {tab.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SettingsLink() {
  const pathname = usePathname();
  const active = isActive(pathname, "/settings");
  return (
    <Link
      href="/settings"
      aria-label="Settings"
      aria-current={active ? "page" : undefined}
      className={cx(
        "pressable ml-auto flex size-10 items-center justify-center rounded-full",
        active ? "bg-brand-soft text-brand" : "text-muted hover:bg-brand-soft hover:text-brand",
      )}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
      </svg>
    </Link>
  );
}

/**
 * Frame for the signed-in app: loads the profile once, sends people who have
 * not finished onboarding back to the right step, and draws the navigation.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, error, loading, setData } = useApi<{ profile: ProfileDTO }>("/api/profile");
  const profile = data?.profile;
  const nextStep = !profile
    ? null
    : !profile.consent_at
      ? "/onboarding/consent"
      : !profile.style_profile
        ? "/onboarding/photo"
        : null;

  useEffect(() => {
    if (nextStep) router.replace(nextStep);
  }, [nextStep, router]);

  return (
    <ToastProvider>
      <header className="sticky top-0 z-30 border-b border-line bg-paper/85 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center px-5 py-2">
          <Link href="/home" className="font-display text-xl font-semibold text-brand">
            CurveAura
          </Link>
          <Suspense>
            <SettingsLink />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 pt-6 pb-28">
        {nextStep ? (
          <Loading />
        ) : error ? (
          <Notice>{error}</Notice>
        ) : (
          <>
            {loading && <Loading />}
            {/* The page renders (and starts loading its own data) straight away, but
                stays hidden until we know onboarding is complete, so nobody who
                still has to onboard sees a flash of the app. */}
            <div hidden={loading}>
              <ProfileContext value={{ profile: profile ?? null, setProfile: (p) => setData(() => ({ profile: p })) }}>
                {children}
              </ProfileContext>
            </div>
          </>
        )}
      </main>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <Suspense>
          <Tabs />
        </Suspense>
      </nav>
    </ToastProvider>
  );
}
