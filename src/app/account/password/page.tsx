import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { PasswordForm } from "@/components/account/forms";
import { changePasswordAction } from "@/lib/auth/actions";
import { isRecentlyAuthenticated } from "@/lib/auth/authorization.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Change password | CIVITA", robots: { index: false } };

export default async function PasswordPage() {
  const { identity } = await requirePageAccess("session", "/account/password");
  return (
    <AccountPageShell title="Change password" description="Use at least 12 characters. Other signed-in devices stay signed in until you sign out everywhere.">
      <PasswordForm action={changePasswordAction} requireCurrent={!isRecentlyAuthenticated(identity!)} />
    </AccountPageShell>
  );
}
