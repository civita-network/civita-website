import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { EmailOnlyForm } from "@/components/account/forms";
import { resendVerificationAction } from "@/lib/auth/actions";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Resend verification email | CIVITA", robots: { index: false } };

export default async function ResendVerificationPage() {
  await enabledConfiguration();
  return (
    <AccountPageShell title="Resend verification email" description="Verify your email address before signing in. The verification link is single-use and expires.">
      <EmailOnlyForm action={resendVerificationAction} submitLabel="Resend verification email" />
    </AccountPageShell>
  );
}
