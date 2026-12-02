// Read-only verification of the authentication configuration before controlled
// activation. It never prints secret values and never writes.
//
//   node --env-file=<file> scripts/check-auth-config.mjs [--supabase] [--database]
//
// --supabase  reads the public Auth settings with the publishable key
// --database  connects as the website's login role with certificate-verified TLS
//             and runs read-only checks inside a READ ONLY transaction
//
// For production values, pull them into a temporary file outside the repository,
// run the script, and delete the file. Running it against production is part of an
// authorized activation step.
import pg from "pg";
import { checkAuthSettings, checkDatabase, checkEnvironment } from "../src/lib/auth/config-check.mjs";
import { policiesPublished } from "../src/lib/auth/policies.mjs";

const args = new Set(process.argv.slice(2));
let failed = 0;
function report(title, results) {
  console.log(`\n${title}`);
  for (const { name, ok, detail } of results) {
    if (!ok) failed += 1;
    console.log(`  ${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  }
}

const { results, config } = checkEnvironment(process.env);
report("Environment", results);

if (args.has("--supabase") && process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) {
  try {
    const response = await fetch(new URL("/auth/v1/settings", process.env.SUPABASE_URL), {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(10_000),
    });
    report("Supabase Auth", checkAuthSettings(response.ok ? await response.json() : null));
  } catch (error) {
    report("Supabase Auth", [{ name: "Auth settings are reachable", ok: false, detail: error.name }]);
  }
}

if (args.has("--database") && config) {
  const client = new pg.Client({ connectionString: config.database.connectionString, ssl: config.database.ssl, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    const { results: databaseResults, serverVersion, policies } = await checkDatabase(client);
    report(`Database (PostgreSQL ${serverVersion})`, databaseResults);
    const current = Object.fromEntries(policies.map((row) => [row.document_type, row]));
    const published = policiesPublished({
      termsOfUse: current.terms_of_use?.version ?? null,
      privacyPolicy: current.privacy_policy?.version ?? null,
      termsOfUseSha256: current.terms_of_use?.content_sha256 ?? null,
      privacyPolicySha256: current.privacy_policy?.content_sha256 ?? null,
    });
    console.log(`\nPolicies: ${published ? "the published versions match this website; registration can open" : "not published or not matching this website; registration stays closed"}`);
  } catch (error) {
    report("Database", [{ name: "Connection with certificate verification", ok: false, detail: error.code ?? error.name }]);
  } finally {
    await client.end().catch(() => {});
  }
}

console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exitCode = failed ? 1 : 0;
