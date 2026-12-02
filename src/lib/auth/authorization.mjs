// Server-side identity and authorization (AUTH-03, AUTH-07, AUTH-10).
//
// Acting user identities come only from the Supabase session: getUser() confirms
// the session with the Auth server, and getClaims() verifies the access token
// signature and supplies the assurance level (aal) and authentication methods
// (amr). Client-submitted UUIDs are never used.

export const RECENT_AUTHENTICATION_SECONDS = 10 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AccessDenied extends Error {
  constructor(reason) {
    super(`Access denied: ${reason}`);
    this.name = "AccessDenied";
    this.reason = reason;
  }
}

function normalizeAmr(amr) {
  if (!Array.isArray(amr)) return [];
  return amr
    .map((entry) => (typeof entry === "string" ? { method: entry, timestamp: 0 } : entry))
    .filter((entry) => entry && typeof entry.method === "string" && Number.isFinite(entry.timestamp));
}

// Returns the verified identity, or null when there is no valid session.
export async function verifySession(supabase) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData?.user;
  if (userError || !user || typeof user.id !== "string" || !UUID.test(user.id)) return null;

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (claimsError || !claims || claims.sub !== user.id || claims.is_anonymous === true) return null;

  return {
    userId: user.id,
    email: typeof user.email === "string" ? user.email : null,
    sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    aal: claims.aal === "aal2" ? "aal2" : "aal1",
    amr: normalizeAmr(claims.amr),
    // From the Auth server's user record: an enrolled factor must be used.
    mfaEnrolled: Array.isArray(user.factors) && user.factors.some((factor) => factor?.status === "verified"),
  };
}

// Most recent authentication event in the session, in seconds since the epoch.
export function lastAuthenticatedAt(identity) {
  return identity.amr.reduce((latest, entry) => Math.max(latest, entry.timestamp), 0);
}

export function isRecentlyAuthenticated(identity, now = Date.now() / 1000, window = RECENT_AUTHENTICATION_SECONDS) {
  return now - lastAuthenticatedAt(identity) <= window;
}

const LEVELS = ["session", "account", "protected", "administrator"];

// Decides whether a verified identity with the given database account status
// satisfies a requirement:
//   session        any valid Supabase session
//   account        an active CIVITA account with a researcher profile
//   protected      also a verified email and acceptance of the current policies
//   administrator  also an administrator assignment, aal2 (MFA), and recent authentication
// Beyond `session`, a user who has enrolled an MFA factor must have completed it (aal2).
export function evaluateAccess(identity, status, requirement, now = Date.now() / 1000) {
  if (!LEVELS.includes(requirement)) throw new Error(`Unknown access requirement ${requirement}`);
  if (!identity) return { allowed: false, reason: "unauthenticated" };
  if (requirement === "session") return { allowed: true, reason: null };

  if (identity.mfaEnrolled && identity.aal !== "aal2") return { allowed: false, reason: "mfa_required" };
  if (!status || status.userId !== identity.userId) return { allowed: false, reason: "account_unavailable" };
  if (status.accountExists && !status.accountActive) return { allowed: false, reason: "account_deleted" };
  if (!status.accountExists || !status.profileComplete) return { allowed: false, reason: "profile_incomplete" };
  if (requirement === "account") return { allowed: true, reason: null };

  if (!status.emailVerified) return { allowed: false, reason: "email_unverified" };
  if (!status.policiesCurrent) return { allowed: false, reason: "policies_outdated" };
  if (requirement === "protected") return { allowed: true, reason: null };

  if (!status.isAdministrator) return { allowed: false, reason: "not_administrator" };
  if (identity.aal !== "aal2") return { allowed: false, reason: "mfa_required" };
  if (!isRecentlyAuthenticated(identity, now)) return { allowed: false, reason: "reauthentication_required" };
  return { allowed: true, reason: null };
}

export function requireAccess(identity, status, requirement, now) {
  const result = evaluateAccess(identity, status, requirement, now);
  if (!result.allowed) throw new AccessDenied(result.reason);
}

// Where to send a browser that lacks the required access.
export function accessRedirect(reason, nextPath = "/account") {
  const next = encodeURIComponent(nextPath);
  switch (reason) {
    case "unauthenticated":
    case "account_deleted":
      return `/login?next=${next}`;
    case "profile_incomplete":
      return "/account/complete";
    case "mfa_required":
      return `/login/mfa?next=${next}`;
    case "reauthentication_required":
      return `/login/reauthenticate?next=${next}`;
    default:
      return "/account";
  }
}
