// Account operations for the minimal email-and-password architecture
// (CIVITA-ADR-INF-0004, revised).
//
// Each operation receives request-scoped dependencies:
//   supabase        server Supabase client bound to the request cookies
//   admin           { createUser(email, password), deleteUser(userId) } using the
//                   server-only secret key
//   verifyPassword  (email, password) => verified user UUID, "rate_limited", or null,
//                   without touching the request session
//   config          authConfiguration() result
//   rateLimit       { check(operation, subjects), fail(operation, subjects) } from
//                   rate-limit.mjs, checked before every call that reaches the Auth
//                   provider
//   client          trusted client address subject, or null when unidentified
//   now             optional clock override in seconds, for tests
//
// Results are plain objects: { ok: true, ... } or { ok: false, message, errors? }.
// A rate-limited result also has status 429 and retryAfter in seconds. Its message
// is the same whether or not an account exists for the email involved.
//
// Supabase Auth is the only account store; CIVITA keeps no account records.

import { evaluateAccess, isRecentlyAuthenticated, verifySession } from "./authorization.mjs";
import { isSharedAccount, registrationAllowed, safeNextPath } from "./config.mjs";
import { retryMessage } from "./rate-limit.mjs";
import { DELETE_CONFIRMATION, parseCredentials, parseEmail, passwordError } from "./validation.mjs";

const GENERIC_SIGN_IN_FAILURE = "The email or password is incorrect, or the account is not available.";
const REGISTRATION_CLOSED = "Registration is not available. CIVITA accounts are provisioned by the maintainer.";
const SHARED_ACCOUNT = "This shared account is managed by the CIVITA maintainer. Contact the maintainer to change it.";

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

async function authorize(deps, requirement) {
  const identity = await verifySession(deps.supabase);
  return { identity, access: evaluateAccess(identity, requirement) };
}

// Registration (local development only) ------------------------------------------

export function registrationState(deps) {
  return { open: registrationAllowed(deps.config.registration) };
}

export async function registerAccount(deps, form) {
  if (!registrationAllowed(deps.config.registration)) return failure(REGISTRATION_CLOSED);
  const { email, password, errors } = parseCredentials(form);
  if (Object.keys(errors).length) return failure("Correct the highlighted fields.", errors);

  // The Auth user is created server-side with the secret key, so Supabase's public
  // sign-up endpoint stays disabled.
  const checkEmail = { ok: true, message: "Check your email to verify your address and finish signing in." };
  const blocked = await limited(deps, "registration", { account: email });
  if (blocked) return blocked;
  const created = await deps.admin.createUser(email, password);
  if (created.error) {
    // Respond identically for an existing address so registration does not reveal accounts.
    if (created.error === "email_exists") return checkEmail;
    if (created.error === "rate_limited") return tooManyAttempts(60);
    if (created.error === "weak_password") return failure("Choose a stronger password.", { password: "Choose a stronger password." });
    return failure("Registration could not be completed. Try again later.");
  }
  const { error: mailError } = await deps.supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${deps.config.siteOrigin}/auth/confirm?next=/account` },
  });
  if (mailError) deps.log?.("verification email not sent", mailError.code ?? "error");
  return checkEmail;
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

// Sign in and sign out ---------------------------------------------------------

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
  return { ok: true, redirect: next };
}

// "local" ends this browser's session; "global" ends every session of the account.
// Shared accounts may sign out only locally, so one collaborator cannot end the
// others' sessions; the maintainer revokes them centrally.
export async function signOut(deps, scope = "local") {
  let effective = scope === "global" ? "global" : "local";
  if (effective === "global") {
    const identity = await verifySession(deps.supabase).catch(() => null);
    if (identity && isSharedAccount(deps.config, identity.email)) effective = "local";
  }
  await deps.supabase.auth.signOut({ scope: effective });
  return { ok: true, redirect: "/" };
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
  // Shared accounts are reset only by the maintainer. The response is identical, so
  // this reveals nothing about the address.
  if (isSharedAccount(deps.config, email)) return sent;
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

// Requires either the current password or an authentication within the recent
// window, which covers a password recovery link. Ends every other session.
export async function changePassword(deps, form) {
  const { identity, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  if (isSharedAccount(deps.config, identity.email)) return failure(SHARED_ACCOUNT);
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

// Account deletion ---------------------------------------------------------------
// Deletes the Supabase Auth user, which removes the email, password hash, and
// sessions. CIVITA holds no other account data, and accepted scientific records
// never reference account UUIDs, so they are unaffected.

export async function deleteOwnAccount(deps, form) {
  const { identity, access } = await authorize(deps, "session");
  if (!access.allowed) return failure("Sign in to continue.");
  if (isSharedAccount(deps.config, identity.email)) return failure(SHARED_ACCOUNT);
  if (form.get("confirmation") !== DELETE_CONFIRMATION) {
    return failure(`Type ${DELETE_CONFIRMATION} to confirm.`, { confirmation: `Type ${DELETE_CONFIRMATION} to confirm.` });
  }
  const check = await confirmPassword(deps, identity, form.get("password"));
  if (typeof check === "object") return check;
  if (check !== "verified") return failure("Enter your current password.", { password: "Enter your current password." });
  try {
    await deps.admin.deleteUser(identity.userId);
  } catch {
    return failure("The account could not be deleted. Try again later.");
  }
  try {
    await deps.supabase.auth.signOut({ scope: "local" });
  } catch {
    // The Auth user and its sessions are already gone; the cookies are cleared either way.
  }
  return { ok: true, redirect: "/account/deleted" };
}
