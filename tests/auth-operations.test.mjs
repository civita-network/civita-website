import assert from "node:assert/strict";
import test from "node:test";
import { contributionAccess } from "../src/lib/auth/contributor.mjs";
import * as operations from "../src/lib/auth/operations.mjs";
import { NOW, OTHER, SHARED_EMAIL, USER, deps, fakeRateLimit, fakeSupabase, form } from "./auth-support.mjs";

function called(recorder, name) {
  return recorder.calls.filter(([call]) => call === name);
}

const sharedSession = () => fakeSupabase({ user: { id: USER, email: SHARED_EMAIL, email_confirmed_at: "2026-12-01T00:00:00Z" } });
const credentials = { email: "researcher@example.test", password: "secret value", next: "/account" };

// Registration -------------------------------------------------------------------

test("registration is refused unless local development registration is enabled", async () => {
  const closed = deps({}, { registration: "closed" });
  const result = await operations.registerAccount(closed, form({ email: "a@example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery" }));
  assert.equal(result.ok, false);
  assert.match(result.message, /provisioned by the maintainer/);
  assert.equal(closed.admin.created.length, 0);
  assert.equal(closed.rateLimit.checks.length, 0);
});

test("local registration creates the Auth user server-side with email and password only", async () => {
  const d = deps();
  const result = await operations.registerAccount(d, form({ email: "Ada@Example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery", firstName: "ignored", userId: OTHER }));
  assert.equal(result.ok, true);
  assert.deepEqual(d.admin.created, [{ email: "ada@example.test", password: "correct horse battery" }]);
  assert.deepEqual(called(d.supabase, "resend")[0][1], { type: "signup", email: "ada@example.test", options: { emailRedirectTo: "https://civita.network/auth/confirm?next=/account" } });
});

test("registration responds identically for an existing email and sends nothing", async () => {
  const existing = deps({}, { createResult: { error: "email_exists" } });
  const fields = form({ email: "a@example.test", password: "correct horse battery", passwordConfirmation: "correct horse battery" });
  assert.deepEqual(await operations.registerAccount(existing, fields), await operations.registerAccount(deps(), fields));
  assert.equal(called(existing.supabase, "resend").length, 0);
});

// Sign-in and sign-out -------------------------------------------------------------

test("sign-in redirects to the safe next path; failures are generic and counted", async () => {
  assert.deepEqual(await operations.signIn(deps(), form({ ...credentials, next: "//evil.example" })), { ok: true, redirect: "/account" });
  const wrong = deps({ supabase: fakeSupabase({ signInError: { status: 400, code: "invalid_credentials" } }) });
  const result = await operations.signIn(wrong, form(credentials));
  assert.equal(result.ok, false);
  assert.match(result.message, /incorrect, or the account is not available/);
  assert.equal(wrong.rateLimit.failures.length, 1);
});

test("signing out everywhere ends every session; shared accounts sign out locally only", async () => {
  const d = deps();
  assert.deepEqual(await operations.signOut(d, "global"), { ok: true, redirect: "/" });
  assert.deepEqual(called(d.supabase, "signOut")[0][1], { scope: "global" });
  const local = deps();
  await operations.signOut(local, "anything");
  assert.deepEqual(called(local.supabase, "signOut")[0][1], { scope: "local" });
  const shared = deps({ supabase: sharedSession() });
  await operations.signOut(shared, "global");
  assert.deepEqual(called(shared.supabase, "signOut")[0][1], { scope: "local" }, "one collaborator cannot end the others' sessions");
});

// Password recovery and change -------------------------------------------------------

test("password reset never reveals accounts and skips shared accounts", async () => {
  const d = deps({ supabase: fakeSupabase({ user: null }) });
  const sent = await operations.requestPasswordReset(d, form({ email: "unknown@example.test" }));
  assert.equal(sent.ok, true);
  assert.equal(called(d.supabase, "resetPasswordForEmail")[0][2].redirectTo, "https://civita.network/auth/confirm?next=/account/password");
  const shared = deps();
  assert.deepEqual(await operations.requestPasswordReset(shared, form({ email: SHARED_EMAIL })), sent);
  assert.equal(called(shared.supabase, "resetPasswordForEmail").length, 0);
});

test("password changes require the current password unless authentication is recent, then end other sessions", async () => {
  const stale = { sub: USER, amr: [{ method: "password", timestamp: NOW - 3600 }] };
  const change = { password: "a brand new passphrase", passwordConfirmation: "a brand new passphrase" };
  const missing = deps({ supabase: fakeSupabase({ claims: stale }) });
  assert.equal((await operations.changePassword(missing, form(change))).ok, false);
  assert.equal(called(missing.supabase, "updateUser").length, 0);
  const withCurrent = deps({ supabase: fakeSupabase({ claims: stale }) });
  assert.equal((await operations.changePassword(withCurrent, form({ ...change, currentPassword: "correct horse battery" }))).ok, true);
  const recovery = deps({ supabase: fakeSupabase({ claims: { sub: USER, amr: [{ method: "otp", timestamp: NOW - 30 }] } }) });
  assert.equal((await operations.changePassword(recovery, form(change))).ok, true);
  assert.deepEqual(called(recovery.supabase, "updateUser")[0][1], { password: change.password });
  assert.deepEqual(called(recovery.supabase, "signOut")[0][1], { scope: "others" });
});

test("shared accounts cannot change their password or delete themselves", async () => {
  const change = deps({ supabase: sharedSession() });
  const result = await operations.changePassword(change, form({ password: "a brand new passphrase", passwordConfirmation: "a brand new passphrase" }));
  assert.equal(result.ok, false);
  assert.match(result.message, /managed by the CIVITA maintainer/);
  assert.equal(called(change.supabase, "updateUser").length, 0);
  const deletion = deps({ supabase: sharedSession() });
  assert.equal((await operations.deleteOwnAccount(deletion, form({ confirmation: "DELETE", password: "correct horse battery" }))).ok, false);
  assert.equal(deletion.admin.deleted.length, 0);
});

// Account deletion -----------------------------------------------------------------

test("account deletion requires confirmation and a fresh password check", async () => {
  for (const [fields, verify] of [
    [{ confirmation: "delete", password: "correct horse battery" }, undefined],
    [{ confirmation: "DELETE", password: "guess" }, undefined],
    [{ confirmation: "DELETE", password: "x" }, async () => OTHER],
  ]) {
    const d = deps(verify ? { verifyPassword: verify } : {});
    assert.equal((await operations.deleteOwnAccount(d, form(fields))).ok, false);
    assert.equal(d.admin.deleted.length, 0);
  }
});

test("account deletion removes the Supabase Auth user of the session and signs out", async () => {
  const d = deps();
  const result = await operations.deleteOwnAccount(d, form({ confirmation: "DELETE", password: "correct horse battery", userId: OTHER }));
  assert.deepEqual(result, { ok: true, redirect: "/account/deleted" });
  assert.deepEqual(d.admin.deleted, [USER], "never the client-submitted userId");
  assert.equal(called(d.supabase, "signOut").length, 1);
});

test("account deletion reports a failure when the Auth service refuses", async () => {
  const d = deps();
  d.admin.deleteUser = async () => {
    throw new Error("Auth unavailable");
  };
  const result = await operations.deleteOwnAccount(d, form({ confirmation: "DELETE", password: "correct horse battery" }));
  assert.equal(result.ok, false);
  assert.equal(called(d.supabase, "signOut").length, 0);
});

test("unauthenticated requests are refused before any limit or provider call", async () => {
  for (const operation of [operations.changePassword, operations.deleteOwnAccount]) {
    const d = deps({ supabase: fakeSupabase({ user: null }) });
    assert.equal((await operation(d, form({ password: "x", confirmation: "DELETE" }))).ok, false);
    assert.equal(d.rateLimit.checks.length, 0);
    assert.equal(d.admin.deleted.length, 0);
  }
});

// Contribution access -------------------------------------------------------------

test("contribution access requires a verified session and never returns identity", async () => {
  const allowed = await contributionAccess(fakeSupabase());
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { authorized: true, scope: ["candidate_contributions"] });
  assert.equal(allowed.headers.get("cache-control"), "private, no-store");

  assert.equal((await contributionAccess(fakeSupabase({ user: null }))).status, 401, "missing session");
  assert.equal((await contributionAccess(fakeSupabase({ claims: { sub: OTHER } }))).status, 401, "token for another user");
  assert.equal((await contributionAccess(fakeSupabase({ userError: { status: 403, code: "session_not_found" } }))).status, 401, "revoked session");
  assert.equal((await contributionAccess(fakeSupabase({ user: { id: USER, email: "a@example.test", email_confirmed_at: null } }))).status, 403, "unverified email");
  const unavailable = await contributionAccess(fakeSupabase({ userError: { name: "AuthRetryableFetchError", status: 0 } }));
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("retry-after"), "30");
});

test("the shared development account may use contribution workflows", async () => {
  assert.equal((await contributionAccess(sharedSession())).status, 200);
});

test("rate limits remain enforced on the remaining operations", async () => {
  const d = deps({ rateLimit: fakeRateLimit({ deny: { sign_in: 90 } }) });
  const result = await operations.signIn(d, form(credentials));
  assert.equal(result.status, 429);
  assert.equal(called(d.supabase, "signInWithPassword").length, 0);
});
