import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountPageShell, Notice } from "@/components/account/page-shell";
import { CompleteProfileForm } from "@/components/account/forms";
import { completeRegistrationAction } from "@/lib/auth/actions";
import { registrationAllowed } from "@/lib/auth/config.mjs";
import { POLICY_VERSIONS, policiesPublished } from "@/lib/auth/policies.mjs";
import { countryOptions } from "@/lib/auth/profile.mjs";
import { requirePageAccess } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Complete your profile | CIVITA", robots: { index: false } };

export default async function CompleteProfilePage() {
  const { deps, identity, status } = await requirePageAccess("session", "/account/complete");
  if (status!.accountExists) redirect("/account");
  const allowed = registrationAllowed(deps.config.registration, identity!.email) && policiesPublished(await deps.store.currentPolicies());
  return (
    <AccountPageShell title="Complete your researcher profile" description="CIVITA needs a few details before you can use your account.">
      {allowed ? (
        <CompleteProfileForm action={completeRegistrationAction} countries={countryOptions()} versions={POLICY_VERSIONS} />
      ) : (
        <Notice>Registration is not open for this account yet.</Notice>
      )}
    </AccountPageShell>
  );
}
