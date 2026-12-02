import assert from "node:assert/strict";
import test from "node:test";
import { AuthUnavailable, accessRedirect, evaluateAccess, isRecentlyAuthenticated, verifySession } from "../src/lib/auth/authorization.mjs";
import { authConfiguration, isSharedAccount, registrationAllowed, registrationPolicy, safeNextPath } from "../src/lib/auth/config.mjs";
import { parseCredentials, parseEmail, passwordError } from "../src/lib/auth/validation.mjs";
import { NOW, OTHER, USER, fakeSupabase, form } from "./auth-support.mjs";

const CA = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
const enabled = {
  NODE_ENV: "production",
  CIVITA_AUTH_ENABLED: "1",
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
  SUPABASE_SECRET_KEY: "sb_secret_synthetic",
  CIVITA_DATABASE_URL: "postgresql://civita_website@db.example.test:5432/postgres",
  CIVITA_DATABASE_CA_CERT: CA,
  CIVITA_RATE_LIMIT_SECRET: "synthetic-rate-limit-secret-0123456789",
};

test("authentication is disabled unless explicitly enabled and fully configured", () => {
  assert.equal(authConfiguration({}), null);
  assert.equal(authConfiguration({ ...enabled, CIVITA_AUTH_ENABLED: "0" }), null);
  for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "CIVITA_DATABASE_URL", "CIVITA_DATABASE_CA_CERT", "CIVITA_RATE_LIMIT_SECRET"]) {
    assert.equal(authConfiguration({ ...enabled, [key]: "" }), null, `missing ${key}`);
  }
  const config = authConfiguration(enabled);
  assert.equal(config.supabaseUrl, "https://project.supabase.co");
  assert.equal(config.siteOrigin, "https://civita.network");
  assert.deepEqual(config.database.ssl, { ca: CA, rejectUnauthorized: true });
  assert.deepEqual(config.registration, { mode: "closed" });
  assert.equal(authConfiguration({ ...enabled, CIVITA_RATE_LIMIT_SECRET: "too-short" }), null, "rate-limit secret of at least 32 characters");
});

test("production configuration requires HTTPS and certificate-verified database TLS", () => {
  assert.equal(authConfiguration({ ...enabled, SUPABASE_URL: "http://project.supabase.co" }), null);
  assert.equal(authConfiguration({ ...enabled, SUPABASE_URL: "http://127.0.0.1:54321" }), null);
  assert.equal(authConfiguration({ ...enabled, CIVITA_DATABASE_URL: enabled.CIVITA_DATABASE_URL + "?sslmode=disable" }), null);
  assert.equal(authConfiguration({ ...enabled, CIVITA_DATABASE_CA_CERT: "not a certificate" }), null);
  const plain = { ...enabled, CIVITA_DATABASE_CA_CERT: "", CIVITA_DATABASE_SSL: "disable", CIVITA_DATABASE_URL: "postgresql://u@127.0.0.1:54322/postgres" };
  assert.equal(authConfiguration(plain), null, "plain local database refused in production");
  assert.equal(authConfiguration({ ...plain, NODE_ENV: "development" }).database.ssl, false);
});

test("self-registration is closed in production and available only for local development", () => {
  assert.equal(registrationPolicy({ NODE_ENV: "production" }).mode, "closed");
  for (const mode of ["local", "open", "allowlist"]) {
    assert.equal(registrationPolicy({ NODE_ENV: "production", CIVITA_REGISTRATION: mode }).mode, "closed", mode);
  }
  assert.equal(registrationPolicy({ NODE_ENV: "development", CIVITA_REGISTRATION: "local" }).mode, "local");
  assert.equal(registrationPolicy({ NODE_ENV: "production", CIVITA_AUTH_ALLOW_LOCAL: "1", CIVITA_REGISTRATION: "local" }).mode, "local", "local test deployments only");
  assert.equal(registrationAllowed(registrationPolicy({ NODE_ENV: "development" })), false, "closed by default even locally");
});

test("shared accounts are recognized case-insensitively", () => {
  const config = authConfiguration({ ...enabled, CIVITA_SHARED_ACCOUNT_EMAILS: " Development@CIVITA.network , other@civita.network" });
  assert.equal(isSharedAccount(config, "development@civita.network"), true);
  assert.equal(isSharedAccount(config, "researcher@example.test"), false);
  assert.equal(isSharedAccount(authConfiguration(enabled), "development@civita.network"), false);
});

test("post-authentication redirects stay on the site", () => {
  assert.equal(safeNextPath("/account/password?x=1"), "/account/password?x=1");
  for (const hostile of ["//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)", "", null, "account"]) {
    assert.equal(safeNextPath(hostile), "/account", String(hostile));
  }
});

test("verifySession requires matching Auth server and verified token identities", async () => {
  const identity = await verifySession(fakeSupabase());
  assert.deepEqual(identity, {
    userId: USER,
    email: "researcher@example.test",
    emailVerified: true,
    sessionId: "s1",
    amr: [{ method: "password", timestamp: NOW - 60 }],
  });
  assert.equal((await verifySession(fakeSupabase({ user: { id: USER, email: "a@example.test", email_confirmed_at: null } }))).emailVerified, false);
  assert.equal(await verifySession(fakeSupabase({ user: null })), null, "no Auth server session");
  assert.equal(await verifySession(fakeSupabase({ claims: null })), null, "token not verified");
  assert.equal(await verifySession(fakeSupabase({ claims: { sub: OTHER } })), null, "token for another user");
  assert.equal(await verifySession(fakeSupabase({ user: { id: "not-a-uuid" }, claims: { sub: "not-a-uuid" } })), null);
  assert.equal(await verifySession(fakeSupabase({ claims: { sub: USER, is_anonymous: true } })), null, "anonymous sessions");
  assert.equal(await verifySession(fakeSupabase({ userError: { status: 403, code: "session_not_found" } })), null, "revoked session");
});

test("an unreachable Auth service is reported as unavailable, not as signed out", async () => {
  for (const userError of [{ name: "AuthRetryableFetchError", status: 0 }, { status: 502 }, { status: 500 }]) {
    await assert.rejects(verifySession(fakeSupabase({ userError })), AuthUnavailable);
  }
});

test("access levels: session, and contributor with a verified email", () => {
  const verified = { userId: USER, emailVerified: true, amr: [] };
  assert.deepEqual(evaluateAccess(null, "session"), { allowed: false, reason: "unauthenticated" });
  assert.deepEqual(evaluateAccess(verified, "session"), { allowed: true, reason: null });
  assert.deepEqual(evaluateAccess(verified, "contributor"), { allowed: true, reason: null });
  assert.deepEqual(evaluateAccess({ ...verified, emailVerified: false }, "contributor"), { allowed: false, reason: "email_unverified" });
  assert.deepEqual(evaluateAccess({ ...verified, emailVerified: false }, "session"), { allowed: true, reason: null });
  assert.throws(() => evaluateAccess(verified, "administrator"), "no administrator level exists");
  assert.equal(accessRedirect("unauthenticated", "/account/delete"), "/login?next=%2Faccount%2Fdelete");
});

test("recent authentication uses the latest amr timestamp", () => {
  assert.equal(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: NOW - 599 }] }, NOW), true);
  assert.equal(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: NOW - 601 }] }, NOW), false);
  assert.equal(isRecentlyAuthenticated({ amr: [] }, NOW), false);
});

test("only email and password are collected", () => {
  assert.equal(parseEmail(form({ email: " Ada@Example.test " })).email, "ada@example.test");
  assert.ok(parseEmail(form({ email: "not-an-email" })).error);
  assert.equal(passwordError("short"), "Use at least 12 characters.");
  assert.equal(passwordError("x".repeat(73)), "Use at most 72 characters.");
  const ok = parseCredentials(form({ email: "ada@example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery", firstName: "ignored" }));
  assert.deepEqual(ok, { email: "ada@example.test", password: "correct horse battery", errors: {} });
  assert.ok(parseCredentials(form({ email: "a@example.test", password: "correct horse battery", passwordConfirmation: "other" })).errors.passwordConfirmation);
});
