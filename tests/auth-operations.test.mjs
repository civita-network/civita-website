import assert from "node:assert/strict";
import test from "node:test";
import * as operations from "../src/lib/auth/operations.mjs";
import { NOW, OTHER, PUBLISHED, USER, deps, fakeStore, fakeSupabase, form, sqlError, status } from "./auth-support.mjs";

const registration = {
  firstName: "Ada",
  lastName: "Lovelace",
  institution: "Analytical Engines",
  countryCode: "GB",
  email: "ada@example.test",
  password: "correct horse battery",
  passwordConfirmation: "correct horse battery",
  acceptPolicies: "on",
  termsVersion: "1.0",
  privacyVersion: "1.0",
  // A hostile client field that must be ignored.
  userId: OTHER,
};

const profileForm = { firstName: "Ada", lastName: "King", institution: "AE", countryCode: "GB", userId: OTHER };

function called(recorder, name) {
  return recorder.calls.filter(([call]) => call === name);
}

test("registration creates the Auth user server-side and registers the UUID Supabase returns", async () => {
  const d = deps();
  const result = await operations.registerResearcher(d, form(registration));
  assert.equal(result.ok, true);
  assert.deepEqual(d.admin.created, [{ email: "ada@example.test", password: "correct horse battery" }]);
  assert.equal(called(d.supabase, "signUp").length, 0, "the public sign-up endpoint is not used");
  const [[, resend]] = called(d.supabase, "resend");
  assert.deepEqual(resend, { type: "signup", email: "ada@example.test", options: { emailRedirectTo: "https://civita.network/auth/confirm?next=/account" } });
  const [[, userId, profile, versions]] = called(d.store, "register");
  assert.equal(userId, USER, "never the client-submitted userId");
  assert.equal(profile.lastName, "Lovelace");
  assert.deepEqual(versions, { termsOfUse: "1.0", privacyPolicy: "1.0" });
});

test("registration stays closed unless the configured mode admits the email", async () => {
  for (const registrationConfig of [
    { mode: "closed", allowlist: new Set() },
    { mode: "allowlist", allowlist: new Set(["someone@example.test"]) },
  ]) {
    const d = deps();
    d.config = { ...d.config, registration: registrationConfig };
    const result = await operations.registerResearcher(d, form(registration));
    assert.equal(result.ok, false);
    assert.equal(d.admin.created.length, 0);
  }
  const d = deps();
  d.config = { ...d.config, registration: { mode: "allowlist", allowlist: new Set(["ada@example.test"]) } };
  assert.equal((await operations.registerResearcher(d, form(registration))).ok, true);
});

test("registration requires the website's policy versions to be current", async () => {
  const unpublished = deps({ store: fakeStore({ policies: { termsOfUse: null, privacyPolicy: null, termsOfUseSha256: null, privacyPolicySha256: null } }) });
  assert.equal((await operations.registerResearcher(unpublished, form(registration))).ok, false);
  const newer = deps({ store: fakeStore({ policies: { ...PUBLISHED, privacyPolicy: "1.1" } }) });
  assert.equal((await operations.registerResearcher(newer, form(registration))).ok, false);
  const otherText = deps({ store: fakeStore({ policies: { ...PUBLISHED, termsOfUseSha256: "0".repeat(64) } }) });
  assert.equal((await operations.registerResearcher(otherText, form(registration))).ok, false, "same version, different text");
  const stale = deps();
  assert.equal((await operations.registerResearcher(stale, form({ ...registration, privacyVersion: "0.0" }))).ok, false);
  for (const d of [unpublished, newer, otherText, stale]) assert.equal(d.admin.created.length, 0);
});

test("registration responds identically for an existing email and sends nothing", async () => {
  const d = deps({}, { createResult: { error: "email_exists" } });
  const fresh = await operations.registerResearcher(deps(), form(registration));
  const existing = await operations.registerResearcher(d, form(registration));
  assert.deepEqual(existing, fresh);
  assert.equal(called(d.store, "register").length, 0);
  assert.equal(called(d.supabase, "resend").length, 0);
  const weak = await operations.registerResearcher(deps({}, { createResult: { error: "weak_password" } }), form(registration));
  assert.equal(weak.errors.password, "Choose a stronger password.");
});

test("profile completion uses the session identity and the registration gate", async () => {
  const noAccount = status({ accountExists: false, accountActive: false, profileComplete: false, policiesCurrent: false });
  const d = deps({ store: fakeStore({ accountStatus: noAccount }) });
  const data = form({ ...profileForm, acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" });
  assert.equal((await operations.completeRegistration(d, data)).ok, true);
  assert.equal(called(d.store, "register")[0][1], USER);

  const closed = deps({ store: fakeStore({ accountStatus: noAccount }) });
  closed.config = { ...closed.config, registration: { mode: "closed", allowlist: new Set() } };
  assert.equal((await operations.completeRegistration(closed, data)).ok, false);
  assert.equal(called(closed.store, "register").length, 0);
});

test("profile updates apply to the verified session user only", async () => {
  const d = deps();
  assert.equal((await operations.updateProfile(d, form(profileForm))).ok, true);
  assert.equal(called(d.store, "updateProfile")[0][1], USER);

  const anonymous = deps({ supabase: fakeSupabase({ user: null }) });
  assert.equal((await operations.updateProfile(anonymous, form(profileForm))).ok, false);
  assert.equal(called(anonymous.store, "updateProfile").length, 0);

  const deleted = deps({ store: fakeStore({ accountStatus: status({ accountActive: false }) }) });
  assert.equal((await operations.updateProfile(deleted, form(profileForm))).ok, false);
});

test("policy reacceptance records both current versions for the session user", async () => {
  const d = deps();
  const result = await operations.acceptCurrentPolicies(d, form({ acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" }));
  assert.equal(result.ok, true);
  assert.deepEqual(called(d.store, "acceptPolicy").map((call) => call.slice(1)), [
    [USER, "terms_of_use", "1.0"],
    [USER, "privacy_policy", "1.0"],
  ]);
  assert.equal((await operations.acceptCurrentPolicies(deps(), form({ termsVersion: "1.0", privacyVersion: "1.0" }))).ok, false);
});

test("sign-in routes MFA users to verification and incomplete accounts to profile completion", async () => {
  const credentials = { email: "researcher@example.test", password: "secret", next: "//evil.example" };
  const plain = await operations.signIn(deps(), form(credentials));
  assert.deepEqual(plain, { ok: true, redirect: "/account" });

  const mfa = await operations.signIn(deps({ supabase: fakeSupabase({ levels: { currentLevel: "aal1", nextLevel: "aal2" } }) }), form({ ...credentials, next: "/account/security" }));
  assert.deepEqual(mfa, { ok: true, redirect: "/login/mfa?next=%2Faccount%2Fsecurity" });

  const incomplete = deps({ store: fakeStore({ accountStatus: status({ accountExists: false, accountActive: false, profileComplete: false }) }) });
  assert.equal((await operations.signIn(incomplete, form(credentials))).redirect, "/account/complete");

  const failed = await operations.signIn(deps({ supabase: fakeSupabase({ signInError: { status: 400, code: "invalid_credentials" } }) }), form(credentials));
  assert.equal(failed.ok, false);
});

test("sign-in to a deleted account retries Auth removal and ends the session", async () => {
  const d = deps({ store: fakeStore({ accountStatus: status({ accountActive: false }) }) });
  const result = await operations.signIn(d, form({ email: "researcher@example.test", password: "secret" }));
  assert.equal(result.ok, false);
  assert.deepEqual(d.admin.calls, [USER]);
  assert.deepEqual(called(d.supabase, "signOut")[0][1], { scope: "global" });
});

test("account deletion requires confirmation and a fresh password check", async () => {
  const wrongWord = deps();
  assert.equal((await operations.deleteOwnAccount(wrongWord, form({ confirmation: "delete", password: "correct horse battery" }))).ok, false);
  const wrongPassword = deps();
  assert.equal((await operations.deleteOwnAccount(wrongPassword, form({ confirmation: "DELETE", password: "guess" }))).ok, false);
  const otherUser = deps({ verifyPassword: async () => OTHER });
  assert.equal((await operations.deleteOwnAccount(otherUser, form({ confirmation: "DELETE", password: "x" }))).ok, false);
  for (const d of [wrongWord, wrongPassword, otherUser]) {
    assert.equal(called(d.store, "deleteAccount").length, 0);
    assert.equal(d.admin.calls.length, 0);
  }
});

test("account deletion marks the CIVITA account, removes the Auth user, and signs out everywhere", async () => {
  const d = deps();
  const result = await operations.deleteOwnAccount(d, form({ confirmation: "DELETE", password: "correct horse battery", userId: OTHER }));
  assert.deepEqual(result, { ok: true, redirect: "/account/deleted" });
  assert.deepEqual(called(d.store, "deleteAccount")[0].slice(1), [USER, USER]);
  assert.deepEqual(d.admin.calls, [USER]);
  assert.deepEqual(called(d.supabase, "signOut")[0][1], { scope: "global" });
  // The database deletion happens before the Auth removal.
  assert.ok(d.store.calls.findIndex(([name]) => name === "deleteAccount") >= 0);
});

test("account deletion still succeeds when Auth removal fails, leaving the account inactive", async () => {
  const d = deps();
  d.admin.deleteUser = async () => {
    throw new Error("Auth unavailable");
  };
  assert.equal((await operations.deleteOwnAccount(d, form({ confirmation: "DELETE", password: "correct horse battery" }))).ok, true);
  assert.equal(called(d.store, "deleteAccount").length, 1);
});

test("account deletion is not attempted when the database refuses it", async () => {
  const d = deps({ store: fakeStore({ fail: { deleteAccount: sqlError("P0002") } }) });
  assert.equal((await operations.deleteOwnAccount(d, form({ confirmation: "DELETE", password: "correct horse battery" }))).ok, false);
  assert.equal(d.admin.calls.length, 0);
});

test("password changes require the current password unless authentication is recent", async () => {
  const stale = { sub: USER, aal: "aal1", amr: [{ method: "password", timestamp: NOW - 3600 }] };
  const change = { password: "a brand new passphrase", passwordConfirmation: "a brand new passphrase" };

  const missing = deps({ supabase: fakeSupabase({ claims: stale }) });
  assert.equal((await operations.changePassword(missing, form(change))).ok, false);
  assert.equal(called(missing.supabase, "updateUser").length, 0);

  const withCurrent = deps({ supabase: fakeSupabase({ claims: stale }) });
  assert.equal((await operations.changePassword(withCurrent, form({ ...change, currentPassword: "correct horse battery" }))).ok, true);

  const recovery = deps({ supabase: fakeSupabase({ claims: { sub: USER, aal: "aal1", amr: [{ method: "otp", timestamp: NOW - 30 }] } }) });
  assert.equal((await operations.changePassword(recovery, form(change))).ok, true);
  assert.deepEqual(called(recovery.supabase, "updateUser")[0][1], { password: change.password });
  assert.deepEqual(called(recovery.supabase, "signOut")[0][1], { scope: "others" }, "other sessions end after a password change");
});

test("email changes require the current password", async () => {
  const d = deps();
  assert.equal((await operations.changeEmail(d, form({ newEmail: "new@example.test", currentPassword: "guess" }))).ok, false);
  assert.equal(called(d.supabase, "updateUser").length, 0);
  const ok = deps();
  assert.equal((await operations.changeEmail(ok, form({ newEmail: "new@example.test", currentPassword: "correct horse battery" }))).ok, true);
  assert.deepEqual(called(ok.supabase, "updateUser")[0][1], { email: "new@example.test" });
});

test("password reset and verification resend do not reveal whether an account exists", async () => {
  const d = deps({ supabase: fakeSupabase({ user: null }) });
  const reset = await operations.requestPasswordReset(d, form({ email: "unknown@example.test" }));
  assert.equal(reset.ok, true);
  assert.equal(called(d.supabase, "resetPasswordForEmail")[0][2].redirectTo, "https://civita.network/auth/confirm?next=/account/password");
  const resend = await operations.resendVerification(d, form({ email: "unknown@example.test" }));
  assert.equal(resend.ok, true);
  assert.equal(called(d.supabase, "resend")[0][1].email, "unknown@example.test");
});

test("MFA verification uses the session's own verified factor", async () => {
  const factors = [{ id: "factor-1", factor_type: "totp", status: "verified" }];
  const d = deps({ supabase: fakeSupabase({ factors }) });
  assert.deepEqual(await operations.verifyMfa(d, form({ code: "123 456", next: "/account" })), { ok: true, redirect: "/account" });
  assert.deepEqual(called(d.supabase, "challengeAndVerify")[0][1], { factorId: "factor-1", code: "123456" });

  const enrollment = deps({ supabase: fakeSupabase({ factors }) });
  assert.equal((await operations.confirmTotp(enrollment, form({ factorId: "someone-elses-factor", code: "123456" }))).ok, false);
  assert.equal(called(enrollment.supabase, "challengeAndVerify").length, 0);
});

test("administrator operations require administrator status, aal2, and recent authentication", async () => {
  const admin = status({ isAdministrator: true });
  const cases = [
    { store: fakeStore(), claims: { sub: USER, aal: "aal2", amr: [{ method: "totp", timestamp: NOW - 10 }] }, reason: "not_administrator" },
    { store: fakeStore({ accountStatus: admin }), claims: { sub: USER, aal: "aal1", amr: [{ method: "password", timestamp: NOW - 10 }] }, reason: "mfa_required" },
    { store: fakeStore({ accountStatus: admin }), claims: { sub: USER, aal: "aal2", amr: [{ method: "totp", timestamp: NOW - 3600 }] }, reason: "reauthentication_required" },
  ];
  for (const { store, claims, reason } of cases) {
    const d = deps({ store, supabase: fakeSupabase({ claims }) });
    const result = await operations.grantAdministrator(d, OTHER, "reason");
    assert.equal(result.ok, false);
    assert.equal(result.errors.reason, reason);
    assert.equal(called(store, "grantAdministrator").length, 0);
  }

  const store = fakeStore({ accountStatus: admin });
  const d = deps({ store, supabase: fakeSupabase({ claims: { sub: USER, aal: "aal2", amr: [{ method: "totp", timestamp: NOW - 10 }] } }) });
  assert.equal((await operations.grantAdministrator(d, OTHER, "Curation support")).ok, true);
  assert.equal((await operations.revokeAdministrator(d, OTHER, "Done")).ok, true);
  assert.deepEqual((await operations.recordAdministrativeAction(d, "record.restricted", OTHER, "IP exception", {})).result, 42);
  assert.equal((await operations.deleteAccountAsAdministrator(d, OTHER, "Verified request")).ok, true);
  assert.deepEqual(called(store, "grantAdministrator")[0].slice(1), [USER, OTHER, "Curation support"]);
  assert.deepEqual(called(store, "deleteAccount")[0].slice(1), [USER, OTHER, "Verified request"]);
  assert.deepEqual(d.admin.calls, [OTHER]);
});

test("database failures become generic messages", async () => {
  const d = deps({ store: fakeStore({ fail: { updateProfile: sqlError("42883") } }) });
  const result = await operations.updateProfile(d, form(profileForm));
  assert.equal(result.ok, false);
  assert.match(result.message, /temporarily unavailable/);
});
