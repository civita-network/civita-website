import type { Metadata } from "next";
import Link from "next/link";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { TotpEnrollment } from "@/components/account/forms";
import { confirmTotpAction, enrollTotpAction } from "@/lib/auth/actions";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Two-factor authentication | CIVITA", robots: { index: false } };

export default async function SecurityPage() {
  const { deps, identity, status } = await requirePageAccess("account", "/account/security");
  const { data } = await deps.supabase.auth.mfa.listFactors();
  const verified = (data?.totp ?? []).filter((factor) => factor.status === "verified");
  return (
    <AccountPageShell
      title="Two-factor authentication"
      description="An authenticator app adds a second step when you sign in. CIVITA administrators must use it."
    >
      {verified.length > 0 ? (
        <>
          <Notice>Two-factor authentication is enabled with {verified.length === 1 ? "one authenticator" : `${verified.length} authenticators`}.</Notice>
          {identity!.aal !== "aal2" && (
            <p className="text-sm">
              This session has not completed two-factor verification.{" "}
              <Link href="/login/mfa?next=/account/security" className="font-semibold text-accent underline">Verify now</Link>.
            </p>
          )}
        </>
      ) : (
        <>
          {status!.isAdministrator && <Notice tone="warning">Administrator functions stay unavailable until two-factor authentication is enabled.</Notice>}
          <TotpEnrollment enroll={enrollTotpAction} confirm={confirmTotpAction} />
        </>
      )}
    </AccountPageShell>
  );
}
