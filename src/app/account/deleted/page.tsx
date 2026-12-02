import type { Metadata } from "next";
import { AccountPageShell } from "@/components/account/page-shell";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Account deleted | CIVITA", robots: { index: false } };

export default async function AccountDeletedPage() {
  await enabledConfiguration();
  return (
    <AccountPageShell
      title="Your login account has been deleted"
      description="You have been signed out. Public CIVITA scientific resources remain available without an account."
    />
  );
}
