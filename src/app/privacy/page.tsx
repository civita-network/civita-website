import type { Metadata } from "next";
import { PolicyDocument, type PolicySection } from "@/components/account/policy-document";
import { POLICY_VERSIONS } from "@/lib/auth/policies.mjs";
import { enabledConfiguration } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Privacy Policy | CIVITA", robots: { index: false } };

const sections: PolicySection[] = [
  {
    heading: "1. Information CIVITA collects",
    paragraphs: [
      "When you register, CIVITA collects your first and last name, email address, institution or independent researcher designation, country, and optional ORCID iD. Supabase Auth, CIVITA's authentication provider, stores your email address, a hash of your password, sign-in sessions, and two-factor authentication factors.",
      "CIVITA records the versions of the Terms of Use and Privacy Policy you accept and when, and keeps audit records of administrative actions concerning accounts.",
    ],
  },
  {
    heading: "2. How CIVITA uses it",
    paragraphs: [
      "CIVITA uses this information to operate your account, send verification, recovery, and account notices, attribute your scientific contributions, authorize protected operations, and keep a record of administrative actions.",
    ],
  },
  {
    heading: "3. Retention after account deletion",
    paragraphs: [
      "When you delete your login account, CIVITA removes your researcher profile and your Supabase Auth account. It retains your permanent account identifier and deletion date, the attribution and provenance needed for scientific submissions it has accepted, your policy acceptance records, and related audit records.",
      "Retained attribution may constitute personal data. Because accepted submissions are permanent scientific records, your ability to have this information erased may be limited. CIVITA handles requests concerning retained information under its documented legal, privacy, intellectual property, and research integrity exceptions.",
    ],
  },
  {
    heading: "4. Service providers",
    paragraphs: [
      "CIVITA uses Supabase for authentication and database hosting and Vercel for website hosting. Transactional email is sent through CIVITA's email provider. These providers process data on CIVITA's behalf.",
    ],
  },
  {
    heading: "5. Your choices",
    paragraphs: [
      "You can view and update your profile, change your email address and password, enable two-factor authentication, and delete your login account from your account settings.",
    ],
  },
  {
    heading: "6. Changes",
    paragraphs: [
      "CIVITA may update this policy. After a material change, you may be asked to accept the new version. Each version you accept is recorded with its date.",
    ],
  },
];

export default async function PrivacyPage() {
  await enabledConfiguration();
  return <PolicyDocument title="CIVITA Privacy Policy" version={POLICY_VERSIONS.privacyPolicy} sections={sections} />;
}
