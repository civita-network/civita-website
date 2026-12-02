// Server-side guard for contribution and testing workflows.
//
// Protected submission endpoints call authorizeContributor() with the
// request-scoped Supabase client before accepting anything. The identity comes only
// from the verified session; endpoints must ignore any user identifier in the
// request. A contributor may submit candidate material for review; authentication
// never grants write access to authoritative scientific records, which change only
// through the approved review process.

import { AuthUnavailable, evaluateAccess, verifySession } from "./authorization.mjs";

const NO_STORE = { "Cache-Control": "private, no-store" };

// Returns { allowed: true, identity } or { allowed: false, status, message }.
export async function authorizeContributor(supabase) {
  let identity;
  try {
    identity = await verifySession(supabase);
  } catch (error) {
    if (error instanceof AuthUnavailable) return { allowed: false, status: 503, message: "Authentication is temporarily unavailable. Try again later." };
    throw error;
  }
  const access = evaluateAccess(identity, "contributor");
  if (access.allowed) return { allowed: true, identity };
  if (access.reason === "unauthenticated") return { allowed: false, status: 401, message: "Sign in to contribute." };
  return { allowed: false, status: 403, message: "Verify your email address to contribute." };
}

export function contributorDenied(result) {
  return Response.json({ authorized: false, message: result.message }, {
    status: result.status,
    headers: result.status === 503 ? { ...NO_STORE, "Retry-After": "30" } : NO_STORE,
  });
}

// GET /api/contributions/access: whether the current session may use contribution
// workflows. It returns no identity and grants nothing by itself.
export async function contributionAccess(supabase) {
  const result = await authorizeContributor(supabase);
  if (!result.allowed) return contributorDenied(result);
  return Response.json({ authorized: true, scope: ["candidate_contributions"] }, { headers: NO_STORE });
}
