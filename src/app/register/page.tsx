import type { Metadata } from "next";
import Link from "next/link";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { RegisterForm } from "@/components/account/forms";
import { registerAction } from "@/lib/auth/actions";
import { registrationState } from "@/lib/auth/operations.mjs";
import { countryOptions } from "@/lib/auth/profile.mjs";
import { accountStore, enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Register | CIVITA", robots: { index: false } };

export default async function RegisterPage() {
  const config = await enabledConfiguration();
  const state = await registrationState({ config, store: accountStore(config) });
  const open = state.mode !== "closed" && state.policiesReady;
  return (
    <AccountPageShell
      title="Register"
      description="A CIVITA account is needed to contribute scientific data and use authenticated tools. Browsing public resources does not require an account."
    >
      {open ? (
        <>
          {state.mode === "allowlist" && <Notice>Registration is currently limited to designated test accounts.</Notice>}
          <RegisterForm action={registerAction} countries={countryOptions()} versions={state.versions} />
        </>
      ) : (
        <Notice>Registration is not open yet. Public scientific resources remain available without an account.</Notice>
      )}
      <p className="text-sm text-muted">
        Already registered?{" "}
        <Link href="/login" className="font-semibold text-accent underline">
          Sign in
        </Link>
        .
      </p>
    </AccountPageShell>
  );
}
