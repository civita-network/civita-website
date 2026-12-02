import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { EmailOnlyForm } from "@/components/account/forms";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Reset your password | CIVITA", robots: { index: false } };

export default async function ForgotPasswordPage() {
  await enabledConfiguration();
  return (
    <AccountPageShell title="Reset your password" description="Enter the email address of your CIVITA account. The reset link is single-use and expires.">
      <EmailOnlyForm action="password-reset" submitLabel="Send reset link" />
    </AccountPageShell>
  );
}
