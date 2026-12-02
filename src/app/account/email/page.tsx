import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { EmailChangeForm } from "@/components/account/forms";
import { changeEmailAction } from "@/lib/auth/actions";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Change email address | CIVITA", robots: { index: false } };

export default async function EmailPage() {
  const { identity } = await requirePageAccess("account", "/account/email");
  return (
    <AccountPageShell title="Change email address" description={`Your current address is ${identity!.email ?? "not available"}. The change takes effect after you confirm it by email.`}>
      <EmailChangeForm action={changeEmailAction} />
    </AccountPageShell>
  );
}
