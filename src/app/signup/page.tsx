import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell, SignupForm } from "@/components/auth";

export const metadata: Metadata = { title: "Create your account" };

export default function Page() {
  return (
    <AuthShell title="Create your account" sub="Upload your clothes once. Get outfit ideas every day.">
      <Suspense>
        <SignupForm />
      </Suspense>
    </AuthShell>
  );
}
