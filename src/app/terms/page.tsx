import type { Metadata } from "next";
import { PolicyDocument } from "@/components/account/policy-document";
import { TERMS_OF_USE } from "@/lib/auth/policy-content.mjs";
import { policiesPublished } from "@/lib/auth/policies.mjs";
import { accountStore, enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Terms of Use | CIVITA" };

export default async function TermsPage() {
  const config = await enabledConfiguration();
  let inEffect = false;
  try {
    inEffect = policiesPublished(await accountStore(config).currentPolicies());
  } catch {
    // Without the database, the version is shown as not yet in effect.
  }
  return <PolicyDocument document={TERMS_OF_USE} inEffect={inEffect} />;
}
