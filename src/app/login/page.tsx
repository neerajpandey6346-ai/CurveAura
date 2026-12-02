import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell, LoginForm } from "@/components/auth";

export const metadata: Metadata = { title: "Welcome back" };

export default function Page() {
  return (
    <AuthShell title="Welcome back" sub="Log in to see your wardrobe and outfits.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
