// Integration tests for the account store against a disposable local database
// with the civita-infrastructure Phase B migration applied, for example:
//
//   cd civita-infrastructure && supabase db start
//   CIVITA_TEST_ADMIN_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test
//
// The suite refuses non-local hosts. It creates a temporary login role in
// civita_app, connects with it as the website would, and leaves synthetic rows
// behind (accounts are retained by design), so use it only on disposable databases.

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { createAccountStore, databaseErrorKind } from "../src/lib/auth/database.mjs";
import { policiesPublished, policyManifest } from "../src/lib/auth/policies.mjs";

const adminUrl = process.env.CIVITA_TEST_ADMIN_DATABASE_URL;
const local = adminUrl && ["127.0.0.1", "localhost"].includes(new URL(adminUrl).hostname);

test("account store against the Phase B schema", { skip: !local && "set CIVITA_TEST_ADMIN_DATABASE_URL to a local disposable database" }, async (t) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const role = `civita_website_test_${randomBytes(4).toString("hex")}`;
  const password = randomBytes(18).toString("base64url");
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' IN ROLE civita_app`);

  const appUrl = new URL(adminUrl);
  appUrl.username = role;
  appUrl.password = password;
  const app = new pg.Pool({ connectionString: appUrl.href, max: 2 });
  const store = createAccountStore((text, values) => app.query(text, values));

  t.after(async () => {
    await app.end();
    await admin.query(`DROP ROLE ${role}`);
    await admin.end();
  });

  // Synthetic fixtures through the maintainer connection.
  const researcher = randomUUID();
  const administrator = randomUUID();
  await admin.query(
    "INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now()), ($3, $4, now())",
    [researcher, `${researcher}@example.test`, administrator, `${administrator}@example.test`],
  );
  // The policy publication migration normally provides the current versions.
  for (const { documentType, version, sha256 } of policyManifest()) {
    await admin.query(
      `INSERT INTO infrastructure.policy_documents (document_type, version, effective_at, content_sha256)
       SELECT $1, $2, now() - interval '1 day', $3
       WHERE NOT EXISTS (SELECT 1 FROM infrastructure.policy_documents WHERE document_type = $1 AND effective_at <= now())`,
      [documentType, version, sha256],
    );
  }
  const versions = await store.currentPolicies();
  assert.equal(policiesPublished(versions), true, "database policy versions and digests match the website text");

  const profile = { firstName: "Ada", lastName: "Lovelace", institution: "Analytical Engines", independentResearcher: false, countryCode: "GB", orcid: "0000-0002-1825-0097" };

  await t.test("registration and status", async () => {
    await store.register(researcher, profile, versions);
    await store.register(administrator, { ...profile, firstName: "Grace", institution: null, independentResearcher: true }, versions);
    const status = await store.status(researcher);
    assert.deepEqual(status, { userId: researcher, accountExists: true, accountActive: true, emailVerified: true, profileComplete: true, policiesCurrent: true, isAdministrator: false });
    assert.equal((await store.profile(researcher)).orcid, "0000-0002-1825-0097");
    assert.equal((await store.acceptances(researcher)).length, 2);
    await assert.rejects(store.register(researcher, profile, versions), (error) => databaseErrorKind(error) === "duplicate");
    await assert.rejects(store.register(randomUUID(), profile, versions), (error) => databaseErrorKind(error) === "unknown_user");
  });

  await t.test("profile update and policy reacceptance", async () => {
    await store.updateProfile(researcher, { ...profile, lastName: "King" });
    assert.equal((await store.profile(researcher)).lastName, "King");
    await store.acceptPolicy(researcher, "privacy_policy", versions.privacyPolicy);
    await assert.rejects(store.acceptPolicy(researcher, "privacy_policy", "superseded"), (error) => databaseErrorKind(error) === "invalid");
  });

  await t.test("the website role cannot write tables or read the audit log directly", async () => {
    await assert.rejects(app.query("UPDATE infrastructure.user_profiles SET last_name = 'X'"), (error) => databaseErrorKind(error) === "forbidden");
    await assert.rejects(app.query("SELECT * FROM infrastructure.audit_events"), (error) => databaseErrorKind(error) === "forbidden");
    await assert.rejects(app.query("SELECT infrastructure.bootstrap_administrator($1, 'x')", [researcher]), (error) => databaseErrorKind(error) === "forbidden");
  });

  await t.test("administrator functions enforce database authorization", async () => {
    await assert.rejects(store.grantAdministrator(researcher, researcher, "self"), (error) => databaseErrorKind(error) === "forbidden");
    // Bootstrap through the maintainer connection only if this database has no administrator yet.
    const { rows } = await admin.query("SELECT count(*)::int AS n FROM infrastructure.administrator_assignments");
    if (rows[0].n === 0) await admin.query("SELECT infrastructure.bootstrap_administrator($1, 'integration test')", [administrator]);
    else await admin.query("INSERT INTO infrastructure.administrator_assignments (user_id) VALUES ($1)", [administrator]);
    assert.equal((await store.status(administrator)).isAdministrator, true);
    assert.ok((await store.recordAdministrativeAction(administrator, "record.restricted", researcher, "integration test", { record: "synthetic" })) > 0);
  });

  await t.test("self-service deletion keeps the provenance anchor", async () => {
    await store.deleteAccount(researcher, researcher);
    const status = await store.status(researcher);
    assert.equal(status.accountExists, true);
    assert.equal(status.accountActive, false);
    assert.equal(status.profileComplete, false);
    assert.equal(await store.profile(researcher), null);
    assert.equal((await store.acceptances(researcher)).length, 2, "acceptance evidence retained");
    await assert.rejects(store.deleteAccount(researcher, researcher), (error) => databaseErrorKind(error) === "not_found");
    // The website then removes the Auth user; the account row survives it.
    await admin.query("DELETE FROM auth.users WHERE id = $1", [researcher]);
    assert.equal((await store.status(researcher)).accountExists, true);
  });
});
