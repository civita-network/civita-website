import type { Metadata } from "next";
import { PolicyDocument } from "@/components/account/policy-document";
import { PRIVACY_POLICY } from "@/lib/auth/policy-content.mjs";
import { policiesPublished } from "@/lib/auth/policies.mjs";
import { accountStore, enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Privacy Policy | CIVITA" };

export default async function PrivacyPage() {
  const config = await enabledConfiguration();
  let inEffect = false;
  try {
    inEffect = policiesPublished(await accountStore(config).currentPolicies());
  } catch {
    // Without the database, the version is shown as not yet in effect.
  }
  return <PolicyDocument document={PRIVACY_POLICY} inEffect={inEffect} />;
}
