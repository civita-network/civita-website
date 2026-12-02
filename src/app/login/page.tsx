import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { LoginForm } from "@/components/account/forms";
import { signInAction } from "@/lib/auth/actions";
import { verifySession } from "@/lib/auth/authorization.mjs";
import { safeNextPath } from "@/lib/auth/config.mjs";
import { createSupabase, enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Sign in | CIVITA", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; link?: string }> }) {
  const config = await enabledConfiguration();
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await verifySession(await createSupabase(config))) redirect(next);
  return (
    <AccountPageShell title="Sign in" description="Sign in to your CIVITA account. Public scientific resources remain available without an account.">
      {params.link === "invalid" && <Notice tone="warning">That link is invalid or has expired. Request a new one.</Notice>}
      <LoginForm action={signInAction} next={next} />
      <p className="text-sm text-muted">
        Need an account?{" "}
        <Link href="/register" className="font-semibold text-accent underline">
          Register
        </Link>
        . Waiting for a verification email?{" "}
        <Link href="/register/verify" className="font-semibold text-accent underline">
          Resend it
        </Link>
        .
      </p>
    </AccountPageShell>
  );
}
