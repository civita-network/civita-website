import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { CodeForm } from "@/components/account/forms";
import { verifyMfaAction } from "@/lib/auth/actions";
import { safeNextPath } from "@/lib/auth/config.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Two-factor authentication | CIVITA", robots: { index: false } };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  await requirePageAccess("session", `/login/mfa?next=${encodeURIComponent(next)}`);
  return (
    <AccountPageShell title="Two-factor authentication" description="Enter the six-digit code from your authenticator app.">
      <CodeForm action={verifyMfaAction} next={next} />
    </AccountPageShell>
  );
}
