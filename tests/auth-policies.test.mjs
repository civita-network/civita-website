import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import manifest from "../src/lib/auth/policy-manifest.json" with { type: "json" };
import { PRIVACY_POLICY, TERMS_OF_USE } from "../src/lib/auth/policy-content.mjs";
import { POLICY_VERSIONS, policiesPublished, policyDigest, policyManifest } from "../src/lib/auth/policies.mjs";
import { PUBLISHED } from "./auth-support.mjs";

const text = (document) => document.sections.flatMap((section) => [section.heading, ...section.paragraphs]).join("\n");

test("the policy manifest matches the published text", () => {
  for (const document of [TERMS_OF_USE, PRIVACY_POLICY]) {
    assert.deepEqual(manifest[document.documentType], { version: document.version, sha256: policyDigest(document) },
      `${document.documentType} changed: create a new version and run node scripts/policy-manifest.mjs --write`);
  }
  assert.match(TERMS_OF_USE.version, /^[0-9A-Za-z][0-9A-Za-z.-]{0,63}$/, "database version format");
});

test("policies count as published only when database versions and digests match", () => {
  assert.equal(policiesPublished(PUBLISHED), true);
  assert.equal(policiesPublished({ ...PUBLISHED, privacyPolicy: "0.9" }), false);
  assert.equal(policiesPublished({ ...PUBLISHED, termsOfUseSha256: null }), false);
  assert.equal(policiesPublished({ termsOfUse: null, privacyPolicy: null }), false);
});

test("the Terms of Use state the AUTH-06 and AUTH-09 commitments", () => {
  const terms = text(TERMS_OF_USE);
  for (const statement of [
    /Accepted scientific submissions become permanent records/,
    /cannot delete, withdraw, or alter your own submissions/,
    /Deleting your login account does not remove your past submissions or that provenance/,
    /Only CIVITA administrators may correct a record, restrict access to it, or remove it, and only under a documented legal, privacy, intellectual property, or research integrity exception/,
    /new account that is not linked/,
    /two-factor authentication/,
    /accept the new version/,
  ]) assert.match(terms, statement);
});

test("the Privacy Policy describes retained records and the limits of erasure", () => {
  const privacy = text(PRIVACY_POLICY);
  for (const statement of [
    /permanent identifier \(a UUID\)/,
    /permanent identifier of the submitting account and the time of submission/,
    /version of the Terms of Use and of this Privacy Policy that you accepted and the time/,
    /identifiers of the acting and affected accounts, the action, the time, the documented reason/,
    /we delete your researcher profile and your authentication account/,
    /Retained provenance and attribution may constitute personal data/,
    /ability to have this information erased may be limited/,
    /Supabase/,
    /Resend/,
    /IP addresses/,
  ]) assert.match(privacy, statement);
});

// When a civita-infrastructure checkout is available (CIVITA_INFRASTRUCTURE_PATH
// or a sibling directory), the latest policy publication migration must publish
// exactly these versions and digests.
const infrastructure = process.env.CIVITA_INFRASTRUCTURE_PATH ?? fileURLToPath(new URL("../../civita-infrastructure", import.meta.url));
const migrations = join(infrastructure, "supabase", "migrations");
// Publication awaiting approval is kept in supabase/pending/, applied after the migrations.
const pending = join(infrastructure, "supabase", "pending");

test("the infrastructure publication migration matches the manifest", { skip: !existsSync(migrations) && "civita-infrastructure checkout not found" }, () => {
  const published = {};
  const files = [migrations, pending]
    .filter((directory) => existsSync(directory))
    .flatMap((directory) => readdirSync(directory).filter((name) => name.endsWith(".sql")).sort().map((name) => join(directory, name)));
  for (const file of files) {
    const sql = readFileSync(file, "utf8");
    for (const [, type, version, sha256] of sql.matchAll(/\('(terms_of_use|privacy_policy)',\s*'([^']+)',\s*[^,]+,\s*'([0-9a-f]{64})'\)/g)) {
      published[type] = { version, sha256 };
    }
  }
  const expected = Object.fromEntries(policyManifest().map(({ documentType, version, sha256 }) => [documentType, { version, sha256 }]));
  assert.deepEqual(published, expected);
  assert.equal(published.terms_of_use.version, POLICY_VERSIONS.termsOfUse);
});
