import type { Metadata } from "next";
import Link from "next/link";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { PolicyReacceptanceForm, ProfileForm } from "@/components/account/forms";
import { acceptPoliciesAction, signOutAction, updateProfileAction } from "@/lib/auth/actions";
import { POLICY_VERSIONS, policiesPublished } from "@/lib/auth/policies.mjs";
import { countryOptions } from "@/lib/auth/profile.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Your account | CIVITA", robots: { index: false } };

const linkClass = "font-semibold text-accent underline";

export default async function AccountPage() {
  const { deps, identity, status } = await requirePageAccess("account", "/account");
  const [profile, current] = await Promise.all([deps.store.profile(identity!.userId), deps.store.currentPolicies()]);
  if (!profile) throw new Error("Profile missing for an active account");

  return (
    <AccountPageShell title="Your account" description={`Signed in as ${identity!.email ?? "your CIVITA account"}.`}>
      {!status!.emailVerified && (
        <Notice tone="warning">
          Verify your email address to use protected CIVITA workflows. <Link href="/register/verify" className={linkClass}>Resend the verification email</Link>.
        </Notice>
      )}
      {!status!.policiesCurrent && (
        <section aria-labelledby="policies-heading" className="grid gap-4">
          <h2 id="policies-heading" className="text-xl font-semibold text-primary">Updated policies</h2>
          {policiesPublished(current) ? (
            <PolicyReacceptanceForm action={acceptPoliciesAction} versions={POLICY_VERSIONS} />
          ) : (
            <Notice>The current policies are being updated. Check back shortly.</Notice>
          )}
        </section>
      )}
      {status!.isAdministrator && identity!.aal !== "aal2" && (
        <Notice tone="warning">
          Administrator functions require two-factor authentication. <Link href="/account/security" className={linkClass}>Set up or use your authenticator</Link>.
        </Notice>
      )}

      <section aria-labelledby="profile-heading" className="grid gap-4">
        <h2 id="profile-heading" className="text-xl font-semibold text-primary">Researcher profile</h2>
        <p className="max-w-[65ch] text-sm text-muted">Names and affiliations are self-reported and confer no privileges.</p>
        <ProfileForm
          action={updateProfileAction}
          countries={countryOptions()}
          values={{
            firstName: profile.firstName,
            lastName: profile.lastName,
            institution: profile.institution,
            independentResearcher: profile.independentResearcher,
            countryCode: profile.countryCode,
            orcid: profile.orcid,
          }}
        />
      </section>

      <section aria-labelledby="security-heading" className="grid gap-3">
        <h2 id="security-heading" className="text-xl font-semibold text-primary">Sign-in and security</h2>
        <ul className="grid gap-2 text-sm">
          <li><Link href="/account/password" className={linkClass}>Change password</Link></li>
          <li><Link href="/account/email" className={linkClass}>Change email address</Link></li>
          <li><Link href="/account/security" className={linkClass}>Two-factor authentication</Link></li>
          <li><Link href="/account/delete" className={linkClass}>Delete login account</Link></li>
        </ul>
        <div className="flex flex-wrap gap-3">
          <form action={signOutAction}>
            <input type="hidden" name="scope" value="local" />
            <button type="submit" className="min-h-11 rounded-md border border-accent px-4 text-sm font-semibold text-primary hover:bg-lavender">Sign out</button>
          </form>
          <form action={signOutAction}>
            <input type="hidden" name="scope" value="global" />
            <button type="submit" className="min-h-11 rounded-md border border-accent px-4 text-sm font-semibold text-primary hover:bg-lavender">Sign out on all devices</button>
          </form>
        </div>
      </section>
    </AccountPageShell>
  );
}
