// Policy versions whose text this website publishes at /terms and /privacy.
// Registration and reacceptance proceed only when these match the current
// versions in infrastructure.policy_documents, so users always accept the text
// they were shown. Publish a new version by updating the page text and this
// file, and by inserting the version through an approved infrastructure migration.

export const POLICY_VERSIONS = Object.freeze({
  termsOfUse: "0.1-draft",
  privacyPolicy: "0.1-draft",
});

export const POLICY_PATHS = Object.freeze({
  termsOfUse: "/terms",
  privacyPolicy: "/privacy",
});

export function policiesPublished(current) {
  return current.termsOfUse === POLICY_VERSIONS.termsOfUse && current.privacyPolicy === POLICY_VERSIONS.privacyPolicy;
}
