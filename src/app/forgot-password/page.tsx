import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell, ForgotPasswordForm } from "@/components/auth";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <AuthShell title="Reset your password" sub="Enter your email and we will send you a reset link.">
      <Suspense>
        <ForgotPasswordForm />
      </Suspense>
    </AuthShell>
  );
}
