// HTTP interface for account operations: POST /api/account/<operation>.
//
// Server Actions always respond with HTTP 200, so the account forms submit here
// instead, which lets rate-limited requests receive HTTP 429 with Retry-After.
// Requests must come from the CIVITA site itself (Origin check) and carry form
// data. Every operation still derives identity from the verified session.

import * as operations from "./operations.mjs";
import { AuthUnavailable } from "./authorization.mjs";
import { RateLimitUnavailable } from "./rate-limit.mjs";

export const ACCOUNT_OPERATIONS = Object.freeze({
  "sign-in": operations.signIn,
  register: operations.registerAccount,
  "password-reset": operations.requestPasswordReset,
  "password-change": operations.changePassword,
  "verification-resend": operations.resendVerification,
  "delete-account": operations.deleteOwnAccount,
});

const UNAVAILABLE = { ok: false, message: "Account services are temporarily unavailable. Try again later." };
const NO_STORE = { "Cache-Control": "private, no-store" };

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...NO_STORE, ...headers } });
}

/**
 * `resolve()` returns the request dependencies, or null when authentication is disabled.
 * @param {Request} request
 * @param {string} operationName
 * @param {{ resolve: () => Promise<any>, siteOrigin: string, log?: (message: string, detail: string) => void }} options
 */
export async function handleAccountPost(request, operationName, { resolve, siteOrigin, log = () => {} }) {
  const operation = Object.hasOwn(ACCOUNT_OPERATIONS, operationName) ? ACCOUNT_OPERATIONS[operationName] : null;
  if (!operation || !siteOrigin) return json({ ok: false, message: "Not found." }, 404);

  // Same-origin form submissions only. Cross-site requests are refused before any work.
  if (request.headers.get("origin") !== siteOrigin) return json({ ok: false, message: "Forbidden." }, 403);
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data") && !type.startsWith("application/x-www-form-urlencoded")) {
    return json({ ok: false, message: "Unsupported request." }, 415);
  }

  let result;
  try {
    const form = await request.formData();
    const deps = await resolve();
    if (!deps) return json({ ok: false, message: "Not found." }, 404);
    result = await operation(deps, form);
  } catch (error) {
    log(error instanceof RateLimitUnavailable ? "rate limiting unavailable" : error instanceof AuthUnavailable ? "authentication unavailable" : "account operation failed", error?.name ?? "error");
    // Fail closed: without the rate limiter, database, or Auth service nothing proceeds.
    return json(UNAVAILABLE, 503, { "Retry-After": "30" });
  }

  const { status, ...body } = result;
  if (status === 429) return json(body, 429, { "Retry-After": String(result.retryAfter) });
  return json(body, 200);
}
