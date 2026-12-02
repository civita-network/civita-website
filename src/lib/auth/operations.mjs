// Account operations for the CIVITA website.
//
// Each operation receives request-scoped dependencies:
//   supabase        server Supabase client bound to the request cookies
//   store           account store from database.mjs
//   admin           { createUser(email, password), deleteUser(userId) } using the
//                   server-only secret key
//   verifyPassword  (email, password) => verified user UUID or null, without
//                   touching the request session
//   config          authConfiguration() result
//   rateLimit       { check(operation, subjects), fail(operation, subjects) } from
//                   rate-limit.mjs; checked before every call that reaches the Auth
//                   provider
//   client          trusted client address subject, or null when unidentified
//   now             optional clock override in seconds, for tests
//
// Results are plain objects: { ok: true, ... } or { ok: false, message, errors? }.
// A rate-limited result also has status 429 and retryAfter in seconds. Its message
// is the same whether or not an account exists for the email involved.

import { evaluateAccess, isRecentlyAuthenticated, verifySession } from "./authorization.mjs";
import { registrationAllowed, safeNextPath } from "./config.mjs";
import { databaseErrorKind } from "./database.mjs";
import { POLICY_VERSIONS, policiesPublished } from "./policies.mjs";
import { retryMessage } from "./rate-limit.mjs";
import { DELETE_CONFIRMATION, parseEmail, parseProfile, parseRegistration, passwordError } from "./profile.mjs";

const GENERIC_SIGN_IN_FAILURE = "The email or password is incorrect, or the account is not available.";
const UNAVAILABLE = "Account services are temporarily unavailable. Try again later.";
const REGISTRATION_CLOSED = "Registration is not open yet.";

function failure(message, errors) {
  return errors ? { ok: false, message, errors } : { ok: false, message };
}

function tooManyAttempts(retryAfter) {
  const seconds = Math.max(1, Math.ceil(retryAfter || 60));
  return { ok: false, status: 429, retryAfter: seconds, message: retryMessage(seconds) };
}

// Returns a 429 result when any limit for the operation is exhausted, else null.
async function limited(deps, operation, subjects = {}) {
  const result = await deps.rateLimit.check(operation, { client: deps.client ?? null, ...subjects });
  return result.allowed ? null : tooManyAttempts(result.retryAfter);
}

function recordFailure(deps, operation, subjects = {}) {
  return deps.rateLimit.fail(operation, { client: deps.client ?? null, ...subjects });
}

// Supabase Auth rate-limit responses (HTTP 429, over_request_rate_limit,
// over_email_send_rate_limit).
function providerLimited(error) {
  return error?.status === 429 || error?.code === "over_request_rate_limit" || error?.code === "over_email_send_rate_limit";
}

function clock(deps) {
  return deps.now ?? Date.now() / 1000;
}

function databaseFailure(error, messages = {}) {
  const kind = databaseErrorKind(error);
  return failure(messages[kind] ?? (kind === "unavailable" ? UNAVAILABLE : "The request could not be completed."));
}

export async function loadContext(deps) {
  const identity = await verifySession(deps.supabase);
  if (!identity) return { identity: null, status: null };
  const status = await deps.store.status(identity.userId);
  return { identity, status };
}

async function authorize(deps, requirement) {
  const context = await loadContext(deps);
  const access = evaluateAccess(context.identity, context.status, requirement, clock(deps));
  return { ...context, access };
}

// Registration ---------------------------------------------------------------

export async function registrationState(deps) {
  const current = await deps.store.currentPolicies();
  return {
    mode: deps.config.registration.mode,
    policiesReady: policiesPublished(current),
    versions: POLICY_VERSIONS,
  };
}

async function policyGate(deps, registration) {
  const current = await deps.store.currentPolicies();
  if (!policiesPublished(current)) return failure(REGISTRATION_CLOSED);
  if (registration.termsVersion !== current.termsOfUse || registration.privacyVersion !== current.privacyPolicy) {
    return failure("The Terms of Use or Privacy Policy changed while you were registering. Review the current versions and try again.");
  }
  return null;
}

export async function registerResearcher(deps, form) {
  const { registration, errors } = parseRegistration(form);
  if (Object.keys(errors).length) return failure("Correct the highlighted fields.", errors);
  if (!registrationAllowed(deps.config.registration, registration.email)) return failure(REGISTRATION_CLOSED);

  const gate = await policyGate(deps, registration);
  if (gate) return gate;

  // The Auth user is created server-side with the secret key, so Supabase's
  // public sign-up endpoint can stay disabled and only this gate creates users.
  const checkEmail = { ok: true, message: "Check your email to verify your address and finish signing in." };
  const blocked = await limited(deps, "registration", { account: registration.email });
  if (blocked) return blocked;
  const created = await deps.admin.createUser(registration.email, registration.password);
  if (created.error) {
    if (created.error === "rate_limited") return tooManyAttempts(60);
    // Respond identically for an existing address so registration does not reveal accounts.
    if (created.error === "email_exists") return checkEmail;
    if (created.error === "weak_password") return failure("Choose a stronger password.", { password: "Choose a stronger password." });
    return failure("Registration could not be completed. Try again later.");
  }

  try {
    await deps.store.register(created.userId, registration.profile, {
      termsOfUse: registration.termsVersion,
      privacyPolicy: registration.privacyVersion,
    });
  } catch (dbError) {
    const kind = databaseErrorKind(dbError);
    // The Auth user exists; the profile can be completed after sign-in.
    if (kind !== "duplicate" && kind !== "unknown_user") deps.log?.("register_account failed", kind);
  }
  const { error: mailError } = await deps.supabase.auth.resend({
    type: "signup",
    email: registration.email,
    options: { emailRedirectTo: `${deps.config.siteOrigin}/auth/confirm?next=/account` },
  });
  if (mailError) deps.log?.("verification email not sent", mailError.code ?? "error");
  return checkEmail;
}

// Profile completion for a signed-in Auth user without a CIVITA account, such as
// a designated test account created by a maintainer or an interrupted registration.
export async function completeRegistration(deps, form) {
  const { identity, status, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  if (status.accountExists) return failure("This account is already registered.");
  if (!registrationAllowed(deps.config.registration, identity.email)) return failure(REGISTRATION_CLOSED);

  const { profile, errors } = parseProfile(form);
  if (form.get("acceptPolicies") !== "on") errors.acceptPolicies = "Accept the Terms of Use and Privacy Policy to continue.";
  if (Object.keys(errors).length) return failure("Correct the highlighted fields.", errors);

  const versions = { termsVersion: String(form.get("termsVersion") ?? ""), privacyVersion: String(form.get("privacyVersion") ?? "") };
  const gate = await policyGate(deps, versions);
  if (gate) return gate;

  try {
    await deps.store.register(identity.userId, profile, { termsOfUse: versions.termsVersion, privacyPolicy: versions.privacyVersion });
  } catch (error) {
    return databaseFailure(error, { duplicate: "This account is already registered." });
  }
  return { ok: true, message: "Your researcher profile is complete." };
}

// Sign in, MFA, reauthentication, sign out -------------------------------------

export async function signIn(deps, form) {
  const { email, error: emailError } = parseEmail(form);
  const password = form.get("password");
  const next = safeNextPath(form.get("next"));
  if (emailError || typeof password !== "string" || !password) return failure(GENERIC_SIGN_IN_FAILURE);

  const blocked = await limited(deps, "sign_in", { account: email });
  if (blocked) return blocked;
  const { error } = await deps.supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") return failure("Verify your email address before signing in. Check your inbox for the verification link.");
    if (providerLimited(error)) return tooManyAttempts(60);
    // Counted for registered and unregistered addresses alike.
    await recordFailure(deps, "sign_in", { account: email });
    return failure(GENERIC_SIGN_IN_FAILURE);
  }

  const { identity, status } = await loadContext(deps);
  if (!identity) return failure(GENERIC_SIGN_IN_FAILURE);

  // A deleted CIVITA account whose Auth user removal did not finish: retry the
  // removal and end the session.
  if (status.accountExists && !status.accountActive) {
    await finishAuthDeletion(deps, identity.userId);
    return failure(GENERIC_SIGN_IN_FAILURE);
  }

  const { data: levels } = await deps.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (levels?.nextLevel === "aal2" && levels.currentLevel !== "aal2") {
    return { ok: true, redirect: `/login/mfa?next=${encodeURIComponent(next)}` };
  }
  return { ok: true, redirect: status.accountExists ? next : "/account/complete" };
}

async function verifiedTotpFactor(supabase) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return null;
  return (data?.totp ?? []).find((factor) => factor.status === "verified") ?? null;
}

export async function verifyMfa(deps, form) {
  const { identity, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  const code = String(form.get("code") ?? "").replace(/\s+/g, "");
  if (!/^[0-9]{6}$/.test(code)) return failure("Enter the six-digit code from your authenticator app.");
  const blocked = await limited(deps, "mfa_verify", { user: identity.userId });
  if (blocked) return blocked;
  const factor = await verifiedTotpFactor(deps.supabase);
  if (!factor) return failure("No verified authenticator is enrolled for this account.");
  const { error } = await deps.supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) {
    if (providerLimited(error)) return tooManyAttempts(60);
    await recordFailure(deps, "mfa_verify", { user: identity.userId });
    return failure("The code is incorrect or expired.");
  }
  return { ok: true, redirect: safeNextPath(form.get("next")) };
}

// Fresh password sign-in on the request session. Renews the amr timestamp used
// for recent-authentication checks. An MFA user returns to aal1 and completes MFA again.
export async function reauthenticate(deps, form) {
  const { identity } = await loadContext(deps);
  if (!identity?.email) return failure("Sign in to continue.");
  const password = form.get("password");
  if (typeof password !== "string" || !password) return failure("Enter your password.");
  const blocked = await limited(deps, "password_check", { user: identity.userId });
  if (blocked) return blocked;
  const { data, error } = await deps.supabase.auth.signInWithPassword({ email: identity.email, password });
  if (providerLimited(error)) return tooManyAttempts(60);
  if (error || data?.user?.id !== identity.userId) {
    await recordFailure(deps, "password_check", { user: identity.userId });
    return failure("The password is incorrect.");
  }
  const next = safeNextPath(form.get("next"));
  const { data: levels } = await deps.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (levels?.nextLevel === "aal2" && levels.currentLevel !== "aal2") {
    return { ok: true, redirect: `/login/mfa?next=${encodeURIComponent(next)}` };
  }
  return { ok: true, redirect: next };
}

export async function signOut(deps, scope = "local") {
  await deps.supabase.auth.signOut({ scope: scope === "global" ? "global" : "local" });
  return { ok: true, redirect: "/" };
}

export async function enrollTotp(deps) {
  const { identity, access } = await authorize(deps, "account");
  if (!access.allowed) return failure("Sign in to continue.");
  const blocked = await limited(deps, "mfa_enroll", { user: identity.userId });
  if (blocked) return blocked;
  // Remove abandoned, unverified enrollments before creating a new one.
  const { data: factors } = await deps.supabase.auth.mfa.listFactors();
  for (const factor of factors?.all ?? []) {
    if (factor.factor_type === "totp" && factor.status !== "verified") await deps.supabase.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await deps.supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "CIVITA authenticator" });
  if (error || !data) return failure("Authenticator enrollment is unavailable. Try again later.");
  return { ok: true, factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export async function confirmTotp(deps, form) {
  const { access } = await authorize(deps, "account");
  if (!access.allowed) return failure("Sign in to continue.");
  const factorId = String(form.get("factorId") ?? "");
  const code = String(form.get("code") ?? "").replace(/\s+/g, "");
  if (!/^[0-9]{6}$/.test(code)) return failure("Enter the six-digit code from your authenticator app.");
  // The factor must belong to the session's own user.
  const { data: factors } = await deps.supabase.auth.mfa.listFactors();
  if (!(factors?.all ?? []).some((factor) => factor.id === factorId)) return failure("Start the enrollment again.");
  const { identity } = await loadContext(deps);
  const blocked = await limited(deps, "mfa_verify", { user: identity.userId });
  if (blocked) return blocked;
  const { error } = await deps.supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    if (providerLimited(error)) return tooManyAttempts(60);
    await recordFailure(deps, "mfa_verify", { user: identity.userId });
    return failure("The code is incorrect or expired.");
  }
  return { ok: true, message: "Two-factor authentication is enabled." };
}

// Profile and policies --------------------------------------------------------

export async function updateProfile(deps, form) {
  const { identity, access } = await authorize(deps, "account");
  if (!access.allowed) return failure("Sign in to continue.");
  const { profile, errors } = parseProfile(form);
  if (Object.keys(errors).length) return failure("Correct the highlighted fields.", errors);
  try {
    await deps.store.updateProfile(identity.userId, profile);
  } catch (error) {
    return databaseFailure(error);
  }
  return { ok: true, message: "Your profile has been updated." };
}

export async function acceptCurrentPolicies(deps, form) {
  const { identity, access } = await authorize(deps, "account");
  if (!access.allowed) return failure("Sign in to continue.");
  if (form.get("acceptPolicies") !== "on") return failure("Accept the Terms of Use and Privacy Policy to continue.");
  const versions = { termsVersion: String(form.get("termsVersion") ?? ""), privacyVersion: String(form.get("privacyVersion") ?? "") };
  const gate = await policyGate(deps, versions);
  if (gate) return gate;
  try {
    await deps.store.acceptPolicy(identity.userId, "terms_of_use", versions.termsVersion);
    await deps.store.acceptPolicy(identity.userId, "privacy_policy", versions.privacyVersion);
  } catch (error) {
    return databaseFailure(error);
  }
  return { ok: true, message: "Thank you. Your acceptance has been recorded." };
}

// Credentials -----------------------------------------------------------------

// Checks the current password for a sensitive action. Returns "verified",
// "incorrect", or a 429 result. Failures count against the user's limit.
async function confirmPassword(deps, identity, password) {
  if (typeof password !== "string" || !password || !identity.email) return "incorrect";
  const blocked = await limited(deps, "password_check", { user: identity.userId });
  if (blocked) return blocked;
  const verified = await deps.verifyPassword(identity.email, password);
  if (verified === "rate_limited") return tooManyAttempts(60);
  if (verified === identity.userId) return "verified";
  await recordFailure(deps, "password_check", { user: identity.userId });
  return "incorrect";
}

export async function requestPasswordReset(deps, form) {
  const { email, error } = parseEmail(form);
  const sent = { ok: true, message: "If an account exists for that address, a password reset link is on its way." };
  if (error) return failure(error);
  const blocked = await limited(deps, "password_reset", { account: email });
  if (blocked) return blocked;
  // Provider errors, including its per-address email interval, are not reported:
  // they could reveal whether the address belongs to an account.
  const { error: providerError } = await deps.supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${deps.config.siteOrigin}/auth/confirm?next=/account/password`,
  });
  if (providerError) deps.log?.("password reset email not sent", providerError.code ?? "error");
  return sent;
}

// Resends the signup verification email. Responds identically whether or not an
// unverified account exists for the address.
export async function resendVerification(deps, form) {
  const identity = await verifySession(deps.supabase);
  const email = identity?.email ?? parseEmail(form).email;
  const sent = { ok: true, message: "If the address belongs to an unverified account, a new verification link is on its way." };
  if (!email || parseEmail(new Map([["email", email]])).error) return failure("Enter a valid email address.");
  const blocked = await limited(deps, "verification_resend", { account: email });
  if (blocked) return blocked;
  const { error: providerError } = await deps.supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${deps.config.siteOrigin}/auth/confirm?next=/account` },
  });
  if (providerError) deps.log?.("verification email not sent", providerError.code ?? "error");
  return sent;
}

// Requires either the current password or an authentication within the recent
// window, which covers a password recovery link.
export async function changePassword(deps, form) {
  const { identity, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  const password = form.get("password");
  const pwError = passwordError(password);
  if (pwError) return failure(pwError, { password: pwError });
  if (form.get("passwordConfirmation") !== password) {
    return failure("The passwords do not match.", { passwordConfirmation: "The passwords do not match." });
  }
  if (!isRecentlyAuthenticated(identity, clock(deps))) {
    const check = await confirmPassword(deps, identity, form.get("currentPassword"));
    if (typeof check === "object") return check;
    if (check !== "verified") return failure("Enter your current password.", { currentPassword: "Enter your current password." });
  }
  const blocked = await limited(deps, "password_change", { user: identity.userId });
  if (blocked) return blocked;
  const { error } = await deps.supabase.auth.updateUser({ password });
  if (error) {
    if (providerLimited(error)) return tooManyAttempts(60);
    if (error.code === "same_password") return failure("Choose a password you have not used for this account.");
    if (error.code === "weak_password") return failure("Choose a stronger password.");
    if (error.code === "reauthentication_needed") return failure("Sign in again before changing your password.");
    return failure("The password could not be changed. Try again later.");
  }
  // End every other session so a compromised device loses access.
  await deps.supabase.auth.signOut({ scope: "others" });
  return { ok: true, message: "Your password has been changed. Other devices have been signed out." };
}

export async function changeEmail(deps, form) {
  const { identity, access } = await authorize(deps, "account");
  if (!access.allowed) return failure("Sign in to continue.");
  const { email, error } = parseEmail(form, "newEmail");
  if (error) return failure(error, { newEmail: error });
  const check = await confirmPassword(deps, identity, form.get("currentPassword"));
  if (typeof check === "object") return check;
  if (check !== "verified") return failure("Enter your current password.", { currentPassword: "Enter your current password." });
  const blocked = await limited(deps, "email_change", { user: identity.userId });
  if (blocked) return blocked;
  const { error: updateError } = await deps.supabase.auth.updateUser(
    { email },
    { emailRedirectTo: `${deps.config.siteOrigin}/auth/confirm?next=/account` },
  );
  if (providerLimited(updateError)) return tooManyAttempts(60);
  if (updateError) return failure("The email address could not be changed. Try again later.");
  return { ok: true, message: "Check both your current and new inboxes to confirm the change." };
}

// Account deletion (AUTH-09) -------------------------------------------------

async function finishAuthDeletion(deps, userId) {
  try {
    await deps.admin.deleteUser(userId);
  } catch {
    // The CIVITA account is already inactive, so access stays denied. The next
    // sign-in retries the removal.
  }
  try {
    // Ends every remaining session if the Auth user removal did not.
    await deps.supabase.auth.signOut({ scope: "global" });
  } catch {
    // Session cookies are cleared by the caller's redirect either way.
  }
}

export async function deleteOwnAccount(deps, form) {
  const { identity, status, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  if (!status.accountExists || !status.accountActive) return failure("This account cannot be deleted from here.");
  if (form.get("confirmation") !== DELETE_CONFIRMATION) {
    return failure(`Type ${DELETE_CONFIRMATION} to confirm.`, { confirmation: `Type ${DELETE_CONFIRMATION} to confirm.` });
  }
  const check = await confirmPassword(deps, identity, form.get("password"));
  if (typeof check === "object") return check;
  if (check !== "verified") return failure("Enter your current password.", { password: "Enter your current password." });
  try {
    await deps.store.deleteAccount(identity.userId, identity.userId);
  } catch (error) {
    return databaseFailure(error);
  }
  await finishAuthDeletion(deps, identity.userId);
  return { ok: true, redirect: "/account/deleted" };
}

// Administrator operations (AUTH-07, AUTH-10) ----------------------------------
// Each re-checks administrator status, aal2, and recent authentication, and uses
// the verified session user as the actor.

async function asAdministrator(deps, operation) {
  const { identity, access } = await authorize(deps, "administrator");
  if (!access.allowed) return failure("Administrator access requires a recent sign-in with two-factor authentication.", { reason: access.reason });
  try {
    return { ok: true, result: await operation(identity.userId) };
  } catch (error) {
    return databaseFailure(error, { forbidden: "Administrator privileges required.", invalid: "A documented reason is required." });
  }
}

export function grantAdministrator(deps, targetUserId, reason) {
  return asAdministrator(deps, (actor) => deps.store.grantAdministrator(actor, targetUserId, reason));
}

export function revokeAdministrator(deps, targetUserId, reason) {
  return asAdministrator(deps, (actor) => deps.store.revokeAdministrator(actor, targetUserId, reason));
}

export function deleteAccountAsAdministrator(deps, targetUserId, reason) {
  return asAdministrator(deps, async (actor) => {
    await deps.store.deleteAccount(actor, targetUserId, reason);
    try {
      await deps.admin.deleteUser(targetUserId);
    } catch {
      // Account is inactive; the Auth user is removed on its next sign-in attempt.
    }
  });
}

export function recordAdministrativeAction(deps, action, targetUserId, reason, details) {
  return asAdministrator(deps, (actor) => deps.store.recordAdministrativeAction(actor, action, targetUserId, reason, details));
}
