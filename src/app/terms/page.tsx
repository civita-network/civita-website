import type { Metadata } from "next";
import { PolicyDocument, type PolicySection } from "@/components/account/policy-document";
import { POLICY_VERSIONS } from "@/lib/auth/policies.mjs";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Terms of Use | CIVITA", robots: { index: false } };

const sections: PolicySection[] = [
  {
    heading: "1. Scope",
    paragraphs: [
      "These Terms of Use govern CIVITA accounts and authenticated CIVITA services. Public scientific resources, documentation, libraries, controlled vocabularies, entity definitions, public datasets, and benchmark results remain available without an account under their own licenses.",
    ],
  },
  {
    heading: "2. Your account",
    paragraphs: [
      "You may hold one CIVITA account. You must provide accurate registration information, keep your password confidential, and verify your email address before using protected workflows. Names, institutions, countries, and ORCID iDs are self-reported and confer no privileges.",
      "CIVITA administrators are assigned explicitly and must use two-factor authentication.",
    ],
  },
  {
    heading: "3. Scientific submissions are permanent",
    paragraphs: [
      "Accepted scientific submissions become part of the permanent CIVITA repository. You cannot delete your own submissions after they are accepted.",
      "Each submission records your account identifier and the time of submission as provenance. Deleting your login account does not remove your past submissions or that provenance from CIVITA.",
      "Only CIVITA administrators may correct, restrict access to, or remove a record, and only under a documented legal, privacy, intellectual property, or research integrity exception. Each such action is recorded.",
    ],
  },
  {
    heading: "4. Account deletion",
    paragraphs: [
      "You may delete your login account from your account settings after confirming your password. Deletion ends your access and sessions and removes your researcher profile. CIVITA retains the minimum provenance needed for accepted submissions and the record of the policy versions you accepted. If you register again, you receive a new, unrelated account.",
    ],
  },
  {
    heading: "5. Acceptable use",
    paragraphs: [
      "Do not attempt to access accounts or data that are not yours, interfere with CIVITA services, or submit material that you do not have the right to contribute. CIVITA may restrict accounts that violate these terms.",
    ],
  },
  {
    heading: "6. Changes",
    paragraphs: [
      "CIVITA may update these terms. After a material change, you may be asked to accept the new version before using authenticated services. Each version you accept is recorded with its date.",
    ],
  },
];

export default async function TermsPage() {
  await enabledConfiguration();
  return <PolicyDocument title="CIVITA Terms of Use" version={POLICY_VERSIONS.termsOfUse} sections={sections} />;
}
