// Server-side identity and authorization for the minimal email-and-password
// architecture (CIVITA-ADR-INF-0004, revised).
//
// Supabase Auth is the only account store. The acting identity comes only from the
// Supabase session: getUser() confirms the session with the Auth server, and
// getClaims() verifies the access token, and both must name the same user.
// Client-submitted UUIDs are never used.
//
// Access levels:
//   visitor      no session; public scientific resources only
//   session      a valid Supabase session (account and security pages)
//   contributor  a valid session with a verified email address; may use explicitly
//                authorized contribution and testing workflows. Being a
//                contributor never grants write access to authoritative records.

export const RECENT_AUTHENTICATION_SECONDS = 10 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The Auth service could not be reached or failed; distinct from "not signed in".
export class AuthUnavailable extends Error {
  constructor(cause) {
    super("Authentication service unavailable", { cause });
    this.name = "AuthUnavailable";
  }
}

function serviceFailure(error) {
  return Boolean(error) && (error.name === "AuthRetryableFetchError" || error.status === 0 || error.status >= 500);
}

function normalizeAmr(amr) {
  if (!Array.isArray(amr)) return [];
  return amr
    .map((entry) => (typeof entry === "string" ? { method: entry, timestamp: 0 } : entry))
    .filter((entry) => entry && typeof entry.method === "string" && Number.isFinite(entry.timestamp));
}

// Returns the verified identity, or null when there is no valid session.
// Throws AuthUnavailable when the Auth service cannot answer.
export async function verifySession(supabase) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (serviceFailure(userError)) throw new AuthUnavailable(userError);
  const user = userData?.user;
  if (userError || !user || typeof user.id !== "string" || !UUID.test(user.id)) return null;

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  if (serviceFailure(claimsError)) throw new AuthUnavailable(claimsError);
  const claims = claimsData?.claims;
  if (claimsError || !claims || claims.sub !== user.id || claims.is_anonymous === true) return null;

  return {
    userId: user.id,
    email: typeof user.email === "string" ? user.email : null,
    // From the Auth server's user record, not from the browser.
    emailVerified: typeof user.email_confirmed_at === "string" && user.email_confirmed_at !== "",
    sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    amr: normalizeAmr(claims.amr),
  };
}

// Most recent authentication event in the session, in seconds since the epoch.
export function lastAuthenticatedAt(identity) {
  return identity.amr.reduce((latest, entry) => Math.max(latest, entry.timestamp), 0);
}

export function isRecentlyAuthenticated(identity, now = Date.now() / 1000, window = RECENT_AUTHENTICATION_SECONDS) {
  return now - lastAuthenticatedAt(identity) <= window;
}

export function evaluateAccess(identity, requirement) {
  if (requirement !== "session" && requirement !== "contributor") throw new Error(`Unknown access requirement ${requirement}`);
  if (!identity) return { allowed: false, reason: "unauthenticated" };
  if (requirement === "contributor" && !identity.emailVerified) return { allowed: false, reason: "email_unverified" };
  return { allowed: true, reason: null };
}

// Where to send a browser that lacks the required access.
export function accessRedirect(reason, nextPath = "/account") {
  if (reason === "unauthenticated") return `/login?next=${encodeURIComponent(nextPath)}`;
  return "/account";
}
