import type { Metadata } from "next";
import Link from "next/link";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { signOutAction } from "@/lib/auth/actions";
import { isSharedAccount } from "@/lib/auth/config.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Your account | CIVITA", robots: { index: false } };

const linkClass = "font-semibold text-accent underline";
const buttonClass = "min-h-11 rounded-md border border-accent px-4 text-sm font-semibold text-primary hover:bg-lavender";

export default async function AccountPage() {
  const { deps, identity } = await requirePageAccess("session", "/account");
  const shared = isSharedAccount(deps.config, identity.email);

  return (
    <AccountPageShell title="Your account" description={`Signed in as ${identity.email ?? "your CIVITA account"}.`}>
      {!identity.emailVerified && (
        <Notice tone="warning">
          Verify your email address to use contribution workflows. <Link href="/register/verify" className={linkClass}>Resend the verification email</Link>.
        </Notice>
      )}
      {shared && (
        <Notice>
          This is a shared CIVITA development account. Its password and sessions are managed by the CIVITA maintainer, and it
          does not identify the individual collaborator who uses it.
        </Notice>
      )}

      <section aria-labelledby="security-heading" className="grid gap-3">
        <h2 id="security-heading" className="text-xl font-semibold text-primary">Sign-in and security</h2>
        {!shared && (
          <ul className="grid gap-2 text-sm">
            <li><Link href="/account/password" className={linkClass}>Change password</Link></li>
            <li><Link href="/account/delete" className={linkClass}>Delete account</Link></li>
          </ul>
        )}
        <div className="flex flex-wrap gap-3">
          <form action={signOutAction}>
            <input type="hidden" name="scope" value="local" />
            <button type="submit" className={buttonClass}>Sign out</button>
          </form>
          {!shared && (
            <form action={signOutAction}>
              <input type="hidden" name="scope" value="global" />
              <button type="submit" className={buttonClass}>Sign out on all devices</button>
            </form>
          )}
        </div>
      </section>
    </AccountPageShell>
  );
}
