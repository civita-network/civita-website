// Prints the policy versions and SHA-256 digests, and the SQL that publishes
// them through a civita-infrastructure migration.
//   node scripts/policy-manifest.mjs           print
//   node scripts/policy-manifest.mjs --write   also update src/lib/auth/policy-manifest.json
import { writeFileSync } from "node:fs";
import { policyManifest } from "../src/lib/auth/policies.mjs";

const entries = policyManifest();
const json = Object.fromEntries(entries.map(({ documentType, version, sha256 }) => [documentType, { version, sha256 }]));
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../src/lib/auth/policy-manifest.json", import.meta.url), JSON.stringify(json, null, 2) + "\n");
}
console.log(JSON.stringify(json, null, 2));
console.log("\nINSERT INTO infrastructure.policy_documents (document_type, version, effective_at, content_sha256) VALUES");
console.log(entries.map(({ documentType, version, sha256 }) => `    ('${documentType}', '${version}', pg_catalog.now(), '${sha256}')`).join(",\n") + ";");
