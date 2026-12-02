import assert from "node:assert/strict";
import test from "node:test";
import { accessRedirect, evaluateAccess, isRecentlyAuthenticated, verifySession } from "../src/lib/auth/authorization.mjs";
import { authConfiguration, registrationAllowed, registrationPolicy, safeNextPath } from "../src/lib/auth/config.mjs";
import { createAccountStore, databaseErrorKind } from "../src/lib/auth/database.mjs";
import { isValidOrcid, parseProfile, parseRegistration } from "../src/lib/auth/profile.mjs";
import { NOW, OTHER, USER, fakeSupabase, form, status } from "./auth-support.mjs";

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
  assert.equal(config.registration.mode, "closed");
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
  assert.equal(authConfiguration({ ...plain, NODE_ENV: "development", CIVITA_DATABASE_URL: "postgresql://u@db.example.test/postgres" }), null);
});

test("registration is closed by default and can be limited to designated accounts", () => {
  assert.equal(registrationAllowed(registrationPolicy({}), "a@example.test"), false);
  assert.equal(registrationAllowed(registrationPolicy({ CIVITA_REGISTRATION: "unexpected" }), "a@example.test"), false);
  const allowlist = registrationPolicy({ CIVITA_REGISTRATION: "allowlist", CIVITA_REGISTRATION_ALLOWLIST: " Tester@Example.test, other@example.test" });
  assert.equal(registrationAllowed(allowlist, "tester@example.test"), true);
  assert.equal(registrationAllowed(allowlist, "stranger@example.test"), false);
  assert.equal(registrationAllowed(registrationPolicy({ CIVITA_REGISTRATION: "open" }), "a@example.test"), true);
});

test("post-authentication redirects stay on the site", () => {
  assert.equal(safeNextPath("/account/security?x=1"), "/account/security?x=1");
  for (const hostile of ["//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)", "", null, "account"]) {
    assert.equal(safeNextPath(hostile), "/account", String(hostile));
  }
});

test("verifySession requires matching Auth server and verified token identities", async () => {
  const identity = await verifySession(fakeSupabase({ claims: { sub: USER, aal: "aal2", session_id: "s", amr: [{ method: "totp", timestamp: NOW }] } }));
  assert.deepEqual(identity, { userId: USER, email: "researcher@example.test", sessionId: "s", aal: "aal2", amr: [{ method: "totp", timestamp: NOW }], mfaEnrolled: false });
  const enrolled = await verifySession(fakeSupabase({ user: { id: USER, factors: [{ status: "unverified" }, { status: "verified" }] } }));
  assert.equal(enrolled.mfaEnrolled, true);
  assert.equal(await verifySession(fakeSupabase({ user: null })), null, "no Auth server session");
  assert.equal(await verifySession(fakeSupabase({ claims: null })), null, "token not verified");
  assert.equal(await verifySession(fakeSupabase({ claims: { sub: OTHER, aal: "aal1" } })), null, "token for another user");
  assert.equal(await verifySession(fakeSupabase({ user: { id: "not-a-uuid" }, claims: { sub: "not-a-uuid" } })), null);
  assert.equal(await verifySession(fakeSupabase({ claims: { sub: USER, aal: "aal1", is_anonymous: true } })), null, "anonymous sessions");
});

test("access requirements are evaluated in order", () => {
  const identity = { userId: USER, aal: "aal1", amr: [{ method: "password", timestamp: NOW - 60 }] };
  const check = (s, requirement, id = identity) => evaluateAccess(id, s, requirement, NOW).reason;
  assert.equal(check(null, "session", null), "unauthenticated");
  assert.equal(check(null, "session"), null);
  assert.equal(check(status({ userId: OTHER }), "account"), "account_unavailable");
  assert.equal(check(status({ accountActive: false }), "account"), "account_deleted");
  assert.equal(check(status({ accountExists: false, profileComplete: false }), "account"), "profile_incomplete");
  assert.equal(check(status({ emailVerified: false }), "account"), null);
  assert.equal(check(status({ emailVerified: false }), "protected"), "email_unverified");
  assert.equal(check(status({ policiesCurrent: false }), "protected"), "policies_outdated");
  assert.equal(check(status(), "protected"), null);
  assert.equal(check(status(), "administrator"), "not_administrator");
  assert.equal(check(status({ isAdministrator: true }), "administrator"), "mfa_required");
  const mfa = { ...identity, aal: "aal2", amr: [{ method: "password", timestamp: NOW - 3600 }, { method: "totp", timestamp: NOW - 11 * 60 }] };
  assert.equal(check(status({ isAdministrator: true }), "administrator", mfa), "reauthentication_required");
  assert.equal(check(status({ isAdministrator: true }), "administrator", { ...mfa, amr: [{ method: "totp", timestamp: NOW - 120 }] }), null);
  assert.throws(() => evaluateAccess(identity, status(), "superuser"));
  const enrolled = { ...identity, mfaEnrolled: true };
  assert.equal(check(status(), "session", enrolled), null, "the MFA challenge page itself needs only a session");
  assert.equal(check(status(), "account", enrolled), "mfa_required", "an enrolled factor must be used");
  assert.equal(check(status(), "account", { ...enrolled, aal: "aal2" }), null);
});

test("recent authentication uses the latest amr timestamp", () => {
  assert.equal(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: NOW - 599 }] }, NOW), true);
  assert.equal(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: NOW - 601 }] }, NOW), false);
  assert.equal(isRecentlyAuthenticated({ amr: [] }, NOW), false);
  assert.equal(accessRedirect("mfa_required", "/account"), "/login/mfa?next=%2Faccount");
  assert.equal(accessRedirect("unauthenticated", "/account/delete"), "/login?next=%2Faccount%2Fdelete");
});

test("profile validation mirrors the database constraints", () => {
  assert.equal(isValidOrcid("0000-0002-1825-0097"), true);
  assert.equal(isValidOrcid("0000-0002-1694-233X"), true);
  assert.equal(isValidOrcid("0000-0002-1825-0098"), false);
  assert.equal(isValidOrcid("0000000218250097"), false);

  const valid = parseProfile(form({ firstName: "  Ada ", lastName: "Lovelace", institution: "Analytical  Engines", countryCode: "gb", orcid: "https://orcid.org/0000-0002-1825-0097" }));
  assert.deepEqual(valid.errors, {});
  assert.deepEqual(valid.profile, { firstName: "Ada", lastName: "Lovelace", institution: "Analytical Engines", independentResearcher: false, countryCode: "GB", orcid: "0000-0002-1825-0097" });

  const independent = parseProfile(form({ firstName: "Grace", lastName: "Hopper", institution: "ignored", independentResearcher: "on", countryCode: "US" }));
  assert.equal(independent.profile.institution, null);
  assert.equal(independent.profile.independentResearcher, true);

  const invalid = parseProfile(form({ firstName: "", lastName: "x".repeat(201), countryCode: "XX", orcid: "0000-0002-1825-0098" }));
  assert.deepEqual(Object.keys(invalid.errors).sort(), ["countryCode", "firstName", "institution", "lastName", "orcid"]);
});

test("registration requires a strong matching password and policy acceptance", () => {
  const base = { firstName: "Ada", lastName: "Lovelace", institution: "AE", countryCode: "GB", email: "Ada@Example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery", acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" };
  const ok = parseRegistration(form(base));
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.registration.email, "ada@example.test");
  assert.equal(parseRegistration(form({ ...base, password: "short", passwordConfirmation: "short" })).errors.password, "Use at least 12 characters.");
  assert.ok(parseRegistration(form({ ...base, passwordConfirmation: "different password" })).errors.passwordConfirmation);
  const { acceptPolicies, ...withoutAcceptance } = base;
  assert.equal(acceptPolicies, "on");
  assert.ok(parseRegistration(form(withoutAcceptance)).errors.acceptPolicies);
  assert.ok(parseRegistration(form({ ...base, email: "not-an-email" })).errors.email);
});

test("the account store passes parameters to the Phase B functions", async () => {
  const queries = [];
  const store = createAccountStore(async (text, values) => {
    queries.push({ text, values });
    if (text.includes("get_account_status")) {
      return { rows: [{ user_id: USER, account_exists: true, account_active: true, email_verified: false, profile_complete: true, policies_current: true, is_administrator: false }] };
    }
    if (text.includes("policy_documents")) return { rows: [{ document_type: "terms_of_use", version: "1", content_sha256: "a" }, { document_type: "privacy_policy", version: "2", content_sha256: "b" }] };
    if (text.includes("record_administrative_action")) return { rows: [{ event_id: "7" }] };
    return { rows: [] };
  });
  assert.equal((await store.status(USER)).emailVerified, false);
  assert.deepEqual(await store.currentPolicies(), { termsOfUse: "1", privacyPolicy: "2", termsOfUseSha256: "a", privacyPolicySha256: "b" });
  await store.register(USER, { firstName: "A", lastName: "B", institution: null, independentResearcher: true, countryCode: "US", orcid: null }, { termsOfUse: "1", privacyPolicy: "2" });
  assert.deepEqual(queries.at(-1).values, [USER, "A", "B", null, true, "US", null, "1", "2"]);
  assert.equal(await store.recordAdministrativeAction(USER, "record.restricted", OTHER, "reason", { record: "r" }), 7);
  assert.deepEqual(queries.at(-1).values, [USER, "record.restricted", OTHER, "reason", '{"record":"r"}']);
  for (const query of queries) assert.doesNotMatch(query.text, /\$\{|' \+/, "parameterized SQL only");
  assert.equal(databaseErrorKind({ code: "42501" }), "forbidden");
  assert.equal(databaseErrorKind({ code: "42883" }), "unavailable");
  assert.equal(databaseErrorKind({}), "error");
});
