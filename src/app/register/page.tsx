import type { Metadata } from "next";
import Link from "next/link";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { RegisterForm } from "@/components/account/forms";
import { registrationState } from "@/lib/auth/operations.mjs";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Register | CIVITA", robots: { index: false } };

export default async function RegisterPage() {
  const config = await enabledConfiguration();
  const { open } = registrationState({ config });
  return (
    <AccountPageShell title="Register" description="Browsing public scientific resources does not require an account.">
      {open ? (
        <>
          <Notice tone="warning">Local development registration. Self-registration is not available on civita.network.</Notice>
          <RegisterForm action="register" />
        </>
      ) : (
        <Notice>Registration is not available. CIVITA accounts are provisioned by the maintainer.</Notice>
      )}
      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-accent underline">
          Sign in
        </Link>
        .
      </p>
    </AccountPageShell>
  );
}
