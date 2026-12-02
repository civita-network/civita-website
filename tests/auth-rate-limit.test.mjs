import assert from "node:assert/strict";
import test from "node:test";
import { handleAccountPost } from "../src/lib/auth/http.mjs";
import * as operations from "../src/lib/auth/operations.mjs";
import {
  OPERATION_LIMITS,
  RateLimitUnavailable,
  clientSubject,
  createRateLimiter,
  pseudonym,
  trustedClientAddress,
} from "../src/lib/auth/rate-limit.mjs";
import { USER, deps, fakeRateLimit, fakeStore, fakeSupabase, form, status } from "./auth-support.mjs";

const SECRET = "synthetic-rate-limit-secret-0123456789";
const ON_VERCEL = { VERCEL: "1", NODE_ENV: "production" };
const headers = (entries) => new Headers(entries);

// Trusted client address --------------------------------------------------------

test("on Vercel only x-vercel-forwarded-for identifies the client", () => {
  assert.equal(trustedClientAddress(headers({ "x-vercel-forwarded-for": "203.0.113.7" }), ON_VERCEL), "203.0.113.7");
  const forged = headers({ "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2", forwarded: "for=198.51.100.3", "x-client-ip": "198.51.100.4" });
  assert.equal(trustedClientAddress(forged, ON_VERCEL), null, "client-supplied forwarding headers are ignored");
  forged.set("x-vercel-forwarded-for", "203.0.113.7");
  assert.equal(trustedClientAddress(forged, ON_VERCEL), "203.0.113.7", "the Vercel header wins over forged ones");
});

test("missing, invalid, or chained client metadata is unidentified", () => {
  for (const value of ["", "   ", "not-an-ip", "203.0.113.7, 198.51.100.1", "203.0.113.7 198.51.100.1", "999.1.1.1", "203.0.113.7:443"]) {
    assert.equal(trustedClientAddress(headers({ "x-vercel-forwarded-for": value }), ON_VERCEL), null, JSON.stringify(value));
  }
  assert.equal(trustedClientAddress(headers({}), ON_VERCEL), null);
});

test("outside Vercel no header is trusted, except a test header in development", () => {
  const request = headers({ "x-vercel-forwarded-for": "203.0.113.7", "x-test-client-ip": "198.51.100.9" });
  assert.equal(trustedClientAddress(request, { NODE_ENV: "production" }), null, "a forged Vercel header off Vercel is ignored");
  assert.equal(trustedClientAddress(request, { NODE_ENV: "production", CIVITA_TRUSTED_CLIENT_IP_HEADER: "x-test-client-ip" }), null, "no test header in production");
  assert.equal(trustedClientAddress(request, { NODE_ENV: "development", CIVITA_TRUSTED_CLIENT_IP_HEADER: "x-test-client-ip" }), "198.51.100.9");
  assert.equal(trustedClientAddress(request, { ...ON_VERCEL, CIVITA_TRUSTED_CLIENT_IP_HEADER: "x-test-client-ip" }), "203.0.113.7", "on Vercel the test header is ignored");
});

test("IPv6 clients are grouped by /64 and IPv4-mapped addresses count as IPv4", () => {
  assert.equal(clientSubject("2001:db8:1:2:aaaa::1"), "2001:0db8:0001:0002::/64");
  assert.equal(clientSubject("2001:DB8:1:2:ffff:ffff:ffff:ffff"), "2001:0db8:0001:0002::/64");
  assert.equal(clientSubject("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(clientSubject("::1"), "0000:0000:0000:0000::/64");
  assert.equal(clientSubject("nonsense"), null);
});

// Pseudonyms ---------------------------------------------------------------------

test("subjects are keyed pseudonyms that never contain the raw value", () => {
  const a = pseudonym(SECRET, "account", "researcher@example.test");
  assert.match(a, /^account:[A-Za-z0-9_-]{43}$/);
  assert.equal(a, pseudonym(SECRET, "account", "researcher@example.test"), "stable");
  assert.notEqual(a, pseudonym(SECRET + "x", "account", "researcher@example.test"), "depends on the secret");
  assert.notEqual(pseudonym(SECRET, "client", "203.0.113.7"), pseudonym(SECRET, "user", "203.0.113.7"), "dimensions are separated");
  assert.doesNotMatch(a, /researcher|example/);
});

// Limiter -----------------------------------------------------------------------

function recordingLimiter(rowsFor = (policies) => policies.map((policy) => ({ policy_name: policy, allowed: true, retry_after_seconds: 0 }))) {
  const calls = [];
  const limiter = createRateLimiter({
    secret: SECRET,
    query: async (text, values) => {
      calls.push(values);
      return { rows: rowsFor(values[0]) };
    },
  });
  return { limiter, calls };
}

test("checks count normal limits and only check failure limits; failures count them", async () => {
  const { limiter, calls } = recordingLimiter();
  assert.deepEqual(await limiter.check("sign_in", { client: "203.0.113.7", account: " Researcher@Example.test " }), { allowed: true, retryAfter: 0 });
  const [policies, subjects, costs] = calls[0];
  assert.deepEqual(policies, ["auth.sign_in.client", "auth.sign_in.global", "auth.sign_in.account"]);
  assert.deepEqual(costs, [1, 1, 0]);
  assert.equal(subjects[0], pseudonym(SECRET, "client", "203.0.113.7"));
  assert.equal(subjects[1], "global");
  assert.equal(subjects[2], pseudonym(SECRET, "account", "researcher@example.test"), "emails are normalized before pseudonymization");

  await limiter.fail("sign_in", { client: "203.0.113.7", account: "researcher@example.test" });
  assert.deepEqual(calls[1], [["auth.sign_in.account"], [pseudonym(SECRET, "account", "researcher@example.test")], [1]]);
});

test("unidentified clients share one conservative subject", async () => {
  const { limiter, calls } = recordingLimiter();
  await limiter.check("password_reset", { client: null, account: "a@example.test" });
  await limiter.check("password_reset", { client: undefined, account: "b@example.test" });
  assert.equal(calls[0][1][0], pseudonym(SECRET, "client", "unidentified"));
  assert.equal(calls[1][1][0], calls[0][1][0]);
});

test("email changes cost two account emails; absent subjects are skipped", async () => {
  const { limiter, calls } = recordingLimiter();
  await limiter.check("email_change", { client: "203.0.113.7", user: USER });
  assert.deepEqual(calls[0][0], ["auth.email_change.user", "auth.email.global"]);
  assert.deepEqual(calls[0][2], [1, 2]);
  await limiter.check("registration", { client: "203.0.113.7", account: "" });
  assert.deepEqual(calls[1][0], ["auth.registration.client", "auth.email.global"]);
});

test("a denied dimension denies the request and reports the longest retry", async () => {
  const { limiter } = recordingLimiter((policies) => policies.map((policy, index) => ({ policy_name: policy, allowed: index === 0, retry_after_seconds: index * 100 })));
  assert.deepEqual(await limiter.check("sign_in", { client: "203.0.113.7", account: "a@example.test" }), { allowed: false, retryAfter: 200 });
});

test("database failures make the limiter unavailable rather than permissive", async () => {
  const failing = createRateLimiter({ secret: SECRET, query: async () => { throw new Error("connection refused"); } });
  await assert.rejects(failing.check("sign_in", { client: "203.0.113.7", account: "a@example.test" }), RateLimitUnavailable);
  const truncated = createRateLimiter({ secret: SECRET, query: async () => ({ rows: [] }) });
  await assert.rejects(truncated.check("sign_in", { client: "203.0.113.7", account: "a@example.test" }), RateLimitUnavailable);
  assert.throws(() => createRateLimiter({ secret: "short", query: async () => ({ rows: [] }) }));
  assert.throws(() => recordingLimiter().limiter.check("unknown_operation", {}));
});

test("every limited operation uses only seeded policies", () => {
  const policies = new Set(Object.values(OPERATION_LIMITS).flat().map((limit) => limit.policy));
  assert.equal(policies.size, 17);
  for (const policy of policies) assert.match(policy, /^auth\.[a-z_]+\.(client|account|user|global)$/);
});

// Operations ---------------------------------------------------------------------

function called(recorder, name) {
  return recorder.calls.filter(([call]) => call === name);
}

const credentials = { email: "researcher@example.test", password: "secret value" };

test("limits are checked before the Auth provider is contacted", async () => {
  const d = deps({ rateLimit: fakeRateLimit({ deny: { sign_in: 120 } }) });
  const result = await operations.signIn(d, form(credentials));
  assert.deepEqual(result, { ok: false, status: 429, retryAfter: 120, message: "Too many attempts. Try again in 2 minutes." });
  assert.equal(called(d.supabase, "signInWithPassword").length, 0);
  assert.deepEqual(d.rateLimit.checks[0], ["sign_in", { client: "203.0.113.7", account: "researcher@example.test" }]);
});

test("failed sign-ins are counted; successful and unconfirmed ones are not", async () => {
  const wrong = deps({ supabase: fakeSupabase({ signInError: { status: 400, code: "invalid_credentials" } }) });
  await operations.signIn(wrong, form(credentials));
  assert.deepEqual(wrong.rateLimit.failures, [["sign_in", { client: "203.0.113.7", account: "researcher@example.test" }]]);

  const ok = deps();
  await operations.signIn(ok, form(credentials));
  assert.equal(ok.rateLimit.failures.length, 0);

  const unconfirmed = deps({ supabase: fakeSupabase({ signInError: { status: 400, code: "email_not_confirmed" } }) });
  await operations.signIn(unconfirmed, form(credentials));
  assert.equal(unconfirmed.rateLimit.failures.length, 0);
});

test("limit responses do not reveal whether an account exists", async () => {
  const registered = await operations.requestPasswordReset(deps({ rateLimit: fakeRateLimit({ deny: { password_reset: 600 } }) }), form({ email: "member@example.test" }));
  const unknown = await operations.requestPasswordReset(deps({ rateLimit: fakeRateLimit({ deny: { password_reset: 600 } }) }), form({ email: "nobody@example.test" }));
  assert.deepEqual(registered, unknown);
  assert.equal(registered.status, 429);

  // The provider's own per-address interval is never surfaced.
  const providerRefused = deps();
  providerRefused.supabase.auth.resetPasswordForEmail = async () => ({ error: { status: 429, code: "over_email_send_rate_limit" } });
  const sent = await operations.requestPasswordReset(providerRefused, form({ email: "member@example.test" }));
  assert.equal(sent.ok, true);
  assert.match(sent.message, /If an account exists/);
});

test("Auth provider rate-limit responses become 429 results", async () => {
  const d = deps({ supabase: fakeSupabase({ signInError: { status: 429, code: "over_request_rate_limit" } }) });
  const result = await operations.signIn(d, form(credentials));
  assert.equal(result.status, 429);
  assert.equal(result.retryAfter, 60);
  assert.equal(d.rateLimit.failures.length, 0, "provider limits are not counted as wrong passwords");
});

test("registration, resend, email change, enrollment, and password checks are limited", async () => {
  const registration = deps({ rateLimit: fakeRateLimit({ deny: { registration: 3600 } }) });
  const fields = { firstName: "Ada", lastName: "Lovelace", institution: "AE", countryCode: "GB", email: "ada@example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery", acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" };
  assert.equal((await operations.registerResearcher(registration, form(fields))).status, 429);
  assert.equal(registration.admin.created.length, 0);

  const resend = deps({ rateLimit: fakeRateLimit({ deny: { verification_resend: 60 } }), supabase: fakeSupabase({ user: null }) });
  assert.equal((await operations.resendVerification(resend, form({ email: "a@example.test" }))).status, 429);
  assert.equal(called(resend.supabase, "resend").length, 0);

  const emailChange = deps({ rateLimit: fakeRateLimit({ deny: { email_change: 60 } }) });
  assert.equal((await operations.changeEmail(emailChange, form({ newEmail: "new@example.test", currentPassword: "correct horse battery" }))).status, 429);
  assert.equal(called(emailChange.supabase, "updateUser").length, 0);

  const enroll = deps({ rateLimit: fakeRateLimit({ deny: { mfa_enroll: 60 } }) });
  assert.equal((await operations.enrollTotp(enroll)).status, 429);
  assert.equal(called(enroll.supabase, "enroll").length, 0);

  const deletion = deps({ rateLimit: fakeRateLimit({ deny: { password_check: 900 } }) });
  assert.equal((await operations.deleteOwnAccount(deletion, form({ confirmation: "DELETE", password: "correct horse battery" }))).status, 429);
  assert.equal(called(deletion.store, "deleteAccount").length, 0);
});

test("wrong passwords and MFA codes count against the session user", async () => {
  const deletion = deps();
  await operations.deleteOwnAccount(deletion, form({ confirmation: "DELETE", password: "guess" }));
  assert.deepEqual(deletion.rateLimit.failures, [["password_check", { client: "203.0.113.7", user: USER }]]);

  const factors = [{ id: "factor-1", factor_type: "totp", status: "verified" }];
  const mfa = deps({ supabase: fakeSupabase({ factors, challengeError: { status: 422, code: "mfa_verification_failed" } }) });
  await operations.verifyMfa(mfa, form({ code: "123456" }));
  assert.deepEqual(mfa.rateLimit.failures, [["mfa_verify", { client: "203.0.113.7", user: USER }]]);
  const limited = deps({ supabase: fakeSupabase({ factors }), rateLimit: fakeRateLimit({ deny: { mfa_verify: 300 } }) });
  assert.equal((await operations.verifyMfa(limited, form({ code: "123456" }))).status, 429);
  assert.equal(called(limited.supabase, "challengeAndVerify").length, 0);
});

test("limited operations still enforce the existing authorization rules", async () => {
  const anonymous = deps({ supabase: fakeSupabase({ user: null }) });
  assert.equal((await operations.enrollTotp(anonymous)).ok, false);
  assert.equal(anonymous.rateLimit.checks.length, 0, "unauthenticated requests are refused before limits are consumed");
  const deleted = deps({ store: fakeStore({ accountStatus: status({ accountActive: false }) }) });
  assert.equal((await operations.changeEmail(deleted, form({ newEmail: "x@example.test", currentPassword: "correct horse battery" }))).ok, false);
});

// HTTP interface -------------------------------------------------------------------

const ORIGIN = "https://civita.network";
function post(operation, body, extraHeaders = { origin: ORIGIN }) {
  return new Request(`${ORIGIN}/api/account/${operation}`, { method: "POST", body, headers: extraHeaders });
}
const body = () => {
  const data = new FormData();
  data.set("email", "researcher@example.test");
  data.set("password", "secret value");
  return data;
};

test("the account API refuses cross-site, malformed, and unknown requests", async () => {
  const resolve = async () => deps();
  assert.equal((await handleAccountPost(post("sign-in", body(), { origin: "https://evil.example" }), "sign-in", { resolve, siteOrigin: ORIGIN })).status, 403);
  assert.equal((await handleAccountPost(post("sign-in", body(), {}), "sign-in", { resolve, siteOrigin: ORIGIN })).status, 403);
  const json = new Request(`${ORIGIN}/api/account/sign-in`, { method: "POST", body: "{}", headers: { origin: ORIGIN, "content-type": "application/json" } });
  assert.equal((await handleAccountPost(json, "sign-in", { resolve, siteOrigin: ORIGIN })).status, 415);
  assert.equal((await handleAccountPost(post("constructor", body()), "constructor", { resolve, siteOrigin: ORIGIN })).status, 404);
  assert.equal((await handleAccountPost(post("sign-in", body()), "sign-in", { resolve: async () => null, siteOrigin: ORIGIN })).status, 404);
});

test("exceeded limits return HTTP 429 with Retry-After", async () => {
  const response = await handleAccountPost(post("sign-in", body()), "sign-in", {
    resolve: async () => deps({ rateLimit: fakeRateLimit({ deny: { sign_in: 75 } }) }),
    siteOrigin: ORIGIN,
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "75");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const json = await response.json();
  assert.equal(json.ok, false);
  assert.equal(json.retryAfter, 75);
  assert.equal(json.status, undefined);
});

test("an unavailable rate limiter fails closed with HTTP 503", async () => {
  const logged = [];
  const d = deps({ rateLimit: fakeRateLimit({ unavailable: true }) });
  const response = await handleAccountPost(post("sign-in", body()), "sign-in", { resolve: async () => d, siteOrigin: ORIGIN, log: (...args) => logged.push(args) });
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /temporarily unavailable/);
  assert.equal(called(d.supabase, "signInWithPassword").length, 0);
  assert.equal(logged.length, 1);
  const broken = await handleAccountPost(post("sign-in", body()), "sign-in", { resolve: async () => { throw new Error("database down"); }, siteOrigin: ORIGIN });
  assert.equal(broken.status, 503);
});

test("successful operations return their result as JSON", async () => {
  const response = await handleAccountPost(post("sign-in", body()), "sign-in", { resolve: async () => deps(), siteOrigin: ORIGIN });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, redirect: "/account" });
});

// With a sibling civita-infrastructure checkout, every policy used here must be
// seeded by its migrations.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const migrations = join(process.env.CIVITA_INFRASTRUCTURE_PATH ?? fileURLToPath(new URL("../../civita-infrastructure", import.meta.url)), "supabase", "migrations");

test("the infrastructure migrations seed every policy the website uses", { skip: !existsSync(migrations) && "civita-infrastructure checkout not found" }, () => {
  const sql = readdirSync(migrations).filter((name) => name.endsWith(".sql")).map((name) => readFileSync(join(migrations, name), "utf8")).join("\n");
  const seeded = new Set([...sql.matchAll(/\('(auth\.[a-z_]+\.[a-z_]+)',\s*\d+,\s*\d+,/g)].map((match) => match[1]));
  for (const policy of new Set(Object.values(OPERATION_LIMITS).flat().map((limit) => limit.policy))) assert.ok(seeded.has(policy), policy);
});
