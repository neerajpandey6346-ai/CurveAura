"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Field, Input, Notice } from "./ui";

export function AuthShell({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10">
      <Link href="/" className="mb-8 font-display text-2xl font-semibold text-brand">
        CurveAura
      </Link>
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 mb-6 text-muted">{sub}</p>
      {children}
    </main>
  );
}

/** Runs an auth action with shared loading and error handling. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<string | null | void>) => {
    setBusy(true);
    setError(null);
    try {
      const message = await fn();
      if (message) setError(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function GoogleButton({ label }: { label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button
        variant="secondary"
        className="w-full"
        loading={busy}
        onClick={() =>
          run(async () => {
            const { error } = await createClient().auth.signInWithOAuth({
              provider: "google",
              options: { redirectTo: `${window.location.origin}/auth/callback` },
            });
            return error?.message;
          })
        }
      >
        {label}
      </Button>
      {error && <Notice>{error}</Notice>}
    </>
  );
}

const Divider = () => (
  <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
    <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
  </div>
);

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const { error } = await createClient().auth.signInWithPassword({ email, password });
      if (error) return error.message;
      router.replace("/home");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {params.get("error") === "link" && (
        <Notice>That link has expired or was already used. Log in, or request a new one.</Notice>
      )}
      {params.get("reset") === "done" && <Notice tone="good">Password updated. Log in with your new password.</Notice>}
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password">
        <Input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        Log in
      </Button>
      <Divider />
      <GoogleButton label="Continue with Google" />
      <p className="flex justify-between pt-2 text-sm">
        <Link href="/forgot-password" className="text-brand underline-offset-2 hover:underline">
          Forgot password?
        </Link>
        <Link href="/signup" className="text-brand underline-offset-2 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adult, setAdult] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (!adult) return "CurveAura is for people aged 18 or older.";
      const { data, error } = await createClient().auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding/consent` },
      });
      if (error) return error.message;
      if (data.session) {
        router.replace("/onboarding/consent");
        router.refresh();
      } else {
        setSent(true);
      }
    });
  };

  if (sent) {
    return (
      <Notice tone="good">
        Check {email} for a confirmation link. Open it on this device to finish creating your account.
      </Notice>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" hint="At least 8 characters.">
        <Input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        I am 18 or older.
      </label>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        Create account
      </Button>
      <Divider />
      <GoogleButton label="Sign up with Google" />
      <p className="pt-2 text-sm">
        Already have an account?{" "}
        <Link href="/login" className="text-brand underline-offset-2 hover:underline">
          Log in
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const { error } = await createClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      if (error) return error.message;
      setSent(true);
    });
  };

  if (sent) {
    return <Notice tone="good">If an account exists for {email}, a reset link is on its way.</Notice>;
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        Send reset link
      </Button>
      <p className="text-sm">
        <Link href="/login" className="text-brand underline-offset-2 hover:underline">
          Back to log in
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm() {
  const { busy, error, run } = useAction();
  const [password, setPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return error.message;
      await supabase.auth.signOut();
      window.location.assign("/login?reset=done");
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="New password" hint="At least 8 characters.">
        <Input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" className="w-full" loading={busy}>
        Save new password
      </Button>
    </form>
  );
}
