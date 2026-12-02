import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { PasswordForm } from "@/components/account/forms";
import { isRecentlyAuthenticated } from "@/lib/auth/authorization.mjs";
import { redirect } from "next/navigation";
import { isSharedAccount } from "@/lib/auth/config.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Change password | CIVITA", robots: { index: false } };

export default async function PasswordPage() {
  const { deps, identity } = await requirePageAccess("session", "/account/password");
  if (isSharedAccount(deps.config, identity.email)) redirect("/account");
  return (
    <AccountPageShell title="Change password" description="Use at least 12 characters. Changing the password signs out your other devices.">
      <PasswordForm action="password-change" requireCurrent={!isRecentlyAuthenticated(identity)} />
    </AccountPageShell>
  );
}
