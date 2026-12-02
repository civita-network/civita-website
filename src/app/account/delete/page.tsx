import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountPageShell } from "@/components/account/page-shell";
import { DeleteAccountForm } from "@/components/account/forms";
import { isSharedAccount } from "@/lib/auth/config.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Delete account | CIVITA", robots: { index: false } };

export default async function DeleteAccountPage() {
  const { deps, identity } = await requirePageAccess("session", "/account/delete");
  if (isSharedAccount(deps.config, identity.email)) redirect("/account");
  return (
    <AccountPageShell title="Delete account" description="Deletion is permanent and signs you out on every device.">
      <div className="max-w-[65ch] space-y-3 text-sm leading-relaxed text-slate">
        <p>Deleting your account removes your email address, password, and sessions from CIVITA&apos;s authentication service.</p>
        <p>
          Scientific records keep their own identifiers and do not depend on your account. Records that CIVITA has accepted remain in
          CIVITA after your account is deleted.
        </p>
        <p>If you need an account again later, the maintainer provisions a new one.</p>
      </div>
      <DeleteAccountForm action="delete-account" />
    </AccountPageShell>
  );
}
