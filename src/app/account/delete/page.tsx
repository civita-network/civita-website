import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { DeleteAccountForm } from "@/components/account/forms";
import { deleteAccountAction } from "@/lib/auth/actions";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Delete login account | CIVITA", robots: { index: false } };

export default async function DeleteAccountPage() {
  await requirePageAccess("account", "/account/delete");
  return (
    <AccountPageShell title="Delete login account" description="Deletion is permanent and signs you out on every device.">
      <div className="max-w-[65ch] space-y-3 text-sm leading-relaxed text-slate">
        <p>Deleting your login account removes your researcher profile and ends access to authenticated CIVITA tools.</p>
        <p>
          Scientific submissions that CIVITA has accepted remain part of the permanent repository. CIVITA keeps the minimum
          provenance needed to attribute them, together with the record of the policies you accepted, as described in the
          Privacy Policy. You cannot delete accepted submissions yourself.
        </p>
        <p>If you register again later, you receive a new account that is not linked to this one.</p>
      </div>
      <DeleteAccountForm action={deleteAccountAction} />
    </AccountPageShell>
  );
}
