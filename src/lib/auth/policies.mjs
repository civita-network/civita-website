// Policy versions and digests published by this website.
//
// policy-manifest.json records the SHA-256 digest of each version's canonical
// text. Tests fail if the text and manifest diverge, and registration or
// reacceptance proceeds only when the database's current version and digest
// (infrastructure.policy_documents) equal these values. Users therefore always
// accept exactly the text the website shows.

import { createHash } from "node:crypto";
import manifest from "./policy-manifest.json" with { type: "json" };
import { POLICY_DOCUMENTS, PRIVACY_POLICY, TERMS_OF_USE } from "./policy-content.mjs";

export const POLICY_VERSIONS = Object.freeze({
  termsOfUse: TERMS_OF_USE.version,
  privacyPolicy: PRIVACY_POLICY.version,
});

export const POLICY_PATHS = Object.freeze({
  termsOfUse: "/terms",
  privacyPolicy: "/privacy",
});

// Canonical form: the JSON serialization of type, version, title, and sections.
export function policyDigest(document) {
  const canonical = JSON.stringify({
    documentType: document.documentType,
    version: document.version,
    title: document.title,
    sections: document.sections.map((section) => ({ heading: section.heading, paragraphs: [...section.paragraphs] })),
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function policyManifest() {
  return POLICY_DOCUMENTS.map((document) => ({
    documentType: document.documentType,
    version: document.version,
    sha256: policyDigest(document),
  }));
}

export const POLICY_DIGESTS = Object.freeze({
  termsOfUse: manifest.terms_of_use.sha256,
  privacyPolicy: manifest.privacy_policy.sha256,
});

// The served text must still match the manifest; an edit without a new version
// and manifest closes registration instead of misrepresenting what was accepted.
const TEXT_MATCHES_MANIFEST =
  policyDigest(TERMS_OF_USE) === POLICY_DIGESTS.termsOfUse &&
  policyDigest(PRIVACY_POLICY) === POLICY_DIGESTS.privacyPolicy &&
  manifest.terms_of_use.version === TERMS_OF_USE.version &&
  manifest.privacy_policy.version === PRIVACY_POLICY.version;

// `current` comes from the account store: versions and digests of the current
// database policy documents.
export function policiesPublished(current) {
  return (
    TEXT_MATCHES_MANIFEST &&
    current.termsOfUse === POLICY_VERSIONS.termsOfUse &&
    current.privacyPolicy === POLICY_VERSIONS.privacyPolicy &&
    current.termsOfUseSha256 === POLICY_DIGESTS.termsOfUse &&
    current.privacyPolicySha256 === POLICY_DIGESTS.privacyPolicy
  );
}
