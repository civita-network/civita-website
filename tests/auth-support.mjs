import { POLICY_DIGESTS, POLICY_VERSIONS } from "../src/lib/auth/policies.mjs";

// Test doubles for the authentication modules. They record every call so tests
// can assert which identities reach Supabase.

export const USER = "6f1d8c1e-4b7a-4c2e-9a51-0d3c2b1a9e7f";
export const OTHER = "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
export const NOW = 1_800_000_000;
export const SHARED_EMAIL = "development@civita.test";

export const PUBLISHED = Object.freeze({
  termsOfUse: POLICY_VERSIONS.termsOfUse,
  privacyPolicy: POLICY_VERSIONS.privacyPolicy,
  termsOfUseSha256: POLICY_DIGESTS.termsOfUse,
  privacyPolicySha256: POLICY_DIGESTS.privacyPolicy,
});

export function form(entries) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

export function fakeSupabase({
  user = { id: USER, email: "researcher@example.test", email_confirmed_at: "2026-12-01T00:00:00Z" },
  userError = null,
  claims = { sub: USER, aal: "aal1", session_id: "s1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  signInError = null,
} = {}) {
  const calls = [];
  const record = (name, ...args) => calls.push([name, ...args]);
  return {
    calls,
    auth: {
      async getUser() {
        record("getUser");
        if (userError) return { data: { user: null }, error: userError };
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 401, message: "no session" } };
      },
      async getClaims() {
        record("getClaims");
        return claims ? { data: { claims }, error: null } : { data: null, error: { message: "invalid" } };
      },
      async signInWithPassword(args) {
        record("signInWithPassword", args);
        return signInError ? { data: { user: null }, error: signInError } : { data: { user }, error: null };
      },
      async signOut(args) {
        record("signOut", args);
        return { error: null };
      },
      async resetPasswordForEmail(email, args) {
        record("resetPasswordForEmail", email, args);
        return { error: null };
      },
      async resend(args) {
        record("resend", args);
        return { error: null };
      },
      async updateUser(attributes, options) {
        record("updateUser", attributes, options);
        return { data: { user }, error: null };
      },
    },
  };
}

// Records rate-limit checks and failures. `deny` maps operation names to a
// retry delay to simulate exhausted limits.
export function fakeRateLimit({ deny = {}, unavailable = false } = {}) {
  const checks = [];
  const failures = [];
  return {
    checks,
    failures,
    async check(operation, subjects) {
      checks.push([operation, subjects]);
      if (unavailable) throw Object.assign(new Error("down"), { name: "RateLimitUnavailable" });
      return operation in deny ? { allowed: false, retryAfter: deny[operation] } : { allowed: true, retryAfter: 0 };
    },
    async fail(operation, subjects) {
      failures.push([operation, subjects]);
    },
  };
}

export function deps(overrides = {}, { createResult = { userId: USER }, registration = "local" } = {}) {
  const deleted = [];
  const created = [];
  return {
    supabase: fakeSupabase(),
    config: {
      siteOrigin: "https://civita.network",
      registration: { mode: registration },
      sharedAccounts: new Set([SHARED_EMAIL]),
    },
    admin: {
      deleted,
      created,
      async createUser(email, password) {
        created.push({ email, password });
        return createResult;
      },
      async deleteUser(userId) {
        deleted.push(userId);
      },
    },
    verifyPassword: async (email, password) => (password === "correct horse battery" ? USER : null),
    rateLimit: fakeRateLimit(),
    client: "203.0.113.7",
    now: NOW,
    ...overrides,
  };
}
