import assert from "node:assert/strict";
import test from "node:test";
import { checkAuthSettings, checkDatabase, checkEnvironment } from "../src/lib/auth/config-check.mjs";

test("environment checks report missing values without printing them", () => {
  const { results, config } = checkEnvironment({});
  assert.equal(config, null);
  assert.ok(results.some((result) => result.name === "SUPABASE_SECRET_KEY is set" && !result.ok));
  assert.ok(results.find((result) => result.name === "Self-registration is disabled").ok, "closed by default");
});

test("environment checks flag unsafe production settings", () => {
  const env = {
    CIVITA_AUTH_ENABLED: "1",
    CIVITA_AUTH_ALLOW_LOCAL: "1",
    CIVITA_TRUSTED_CLIENT_IP_HEADER: "x-test",
    CIVITA_REGISTRATION: "local",
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "same",
    SUPABASE_SECRET_KEY: "same",
    CIVITA_DATABASE_URL: "postgresql://postgres.ref@pooler.example.test:6543/postgres?sslmode=require",
    CIVITA_DATABASE_CA_CERT: "not a certificate",
    CIVITA_RATE_LIMIT_SECRET: "short",
  };
  const failed = checkEnvironment(env).results.filter((result) => !result.ok).map((result) => result.name);
  for (const name of [
    "CIVITA_AUTH_ALLOW_LOCAL is not set",
    "CIVITA_TRUSTED_CLIENT_IP_HEADER is not set",
    "Self-registration is disabled",
    "Shared accounts are listed in CIVITA_SHARED_ACCOUNT_EMAILS",
    "SUPABASE_SECRET_KEY differs from the publishable key",
    "CIVITA_DATABASE_URL is a PostgreSQL URL without sslmode",
    "CIVITA_DATABASE_URL does not use the postgres superuser",
    "CIVITA_DATABASE_CA_CERT is a valid certificate",
    "CIVITA_RATE_LIMIT_SECRET has at least 32 characters",
    "The website would enable authentication with this configuration",
  ]) assert.ok(failed.includes(name), name);
  const text = JSON.stringify(checkEnvironment(env));
  assert.doesNotMatch(text, /same|short/, "values are never reported");
});

test("Auth settings checks require disabled sign-up, confirmation, and email only", () => {
  const good = { disable_signup: true, mailer_autoconfirm: false, external: { email: true, google: false, anonymous_users: false, phone: false } };
  assert.ok(checkAuthSettings(good).every((result) => result.ok));
  const bad = checkAuthSettings({ disable_signup: false, mailer_autoconfirm: true, external: { email: true, anonymous_users: true, github: true } });
  assert.deepEqual(bad.map((result) => result.ok), [false, false, true, false]);
  assert.match(bad[3].detail, /anonymous_users, github/);
  assert.ok(checkAuthSettings(null).every((result) => !result.ok));
});

test("database checks run read-only and roll back", async () => {
  const statements = [];
  const client = {
    async query(text) {
      statements.push(text.trim().split(/\s+/).slice(0, 2).join(" "));
      if (text.includes("login_role")) {
        return { rows: [{ login_role: "civita_website", in_civita_app: true, is_superuser: false, ssl: true, server_version: "17.12", application_role_migration: true, rate_limit_migration: true, can_rate_limit: true, no_experimental_access: true, no_auth_access: true }] };
      }
      return { rows: [] };
    },
  };
  const { results } = await checkDatabase(client);
  assert.ok(results.every((result) => result.ok));
  assert.equal(statements[0], "BEGIN READ");
  assert.equal(statements.at(-1), "ROLLBACK");
  assert.ok(statements.slice(1, -1).every((statement) => statement.startsWith("SELECT")));
});
