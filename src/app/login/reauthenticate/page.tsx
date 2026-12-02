import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { PasswordConfirmForm } from "@/components/account/forms";
import { reauthenticateAction } from "@/lib/auth/actions";
import { safeNextPath } from "@/lib/auth/config.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Confirm your identity | CIVITA", robots: { index: false } };

export default async function ReauthenticatePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  await requirePageAccess("session", `/login/reauthenticate?next=${encodeURIComponent(next)}`);
  return (
    <AccountPageShell title="Confirm your identity" description="This action requires a recent sign-in. Enter your password to continue.">
      <PasswordConfirmForm action={reauthenticateAction} next={next} />
    </AccountPageShell>
  );
}
