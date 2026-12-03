import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { LoginForm } from "@/components/account/forms";
import { verifySession } from "@/lib/auth/authorization.mjs";
import { safeNextPath } from "@/lib/auth/config.mjs";
import { createSupabase, enabledConfiguration } from "@/lib/auth/server";
import { policyBundle, policyHref } from "@/lib/policy-pages";

export const metadata: Metadata = { title: "Sign in | CIVITA", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; link?: string }> }) {
  const config = await enabledConfiguration();
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await verifySession(await createSupabase(config))) redirect(next);
  return (
    <AccountPageShell title="Sign in" description="Sign in to use CIVITA contribution workflows. Public scientific resources remain available without an account.">
      {params.link === "invalid" && <Notice tone="warning">That link is invalid or has expired. Request a new one.</Notice>}
      <LoginForm action="sign-in" next={next} />
      <p className="text-sm text-muted">
        CIVITA accounts are provisioned by the maintainer. Waiting for a verification email?{" "}
        <Link href="/register/verify" className="font-semibold text-accent underline">
          Resend it
        </Link>
        .
      </p>
      {policyBundle && (
        <nav aria-label="Sign-in policies" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
          <Link className="underline underline-offset-4" href={policyHref("terms-of-use")}>Terms of Use</Link>
          <Link className="underline underline-offset-4" href={policyHref("privacy-policy")}>Privacy Policy</Link>
        </nav>
      )}
    </AccountPageShell>
  );
}
