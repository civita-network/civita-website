import { POLICY_DIGESTS, POLICY_VERSIONS } from "../src/lib/auth/policies.mjs";

// Test doubles for the authentication modules. They record every call so tests
// can assert which identities reach Supabase and the database.

export const USER = "6f1d8c1e-4b7a-4c2e-9a51-0d3c2b1a9e7f";
export const OTHER = "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
export const NOW = 1_800_000_000;

export function form(entries) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

export function fakeSupabase({
  user = { id: USER, email: "researcher@example.test" },
  claims = { sub: USER, aal: "aal1", session_id: "s1", amr: [{ method: "password", timestamp: NOW - 60 }] },
  signInError = null,
  levels = { currentLevel: "aal1", nextLevel: "aal1" },
  factors = [],
  challengeError = null,
} = {}) {
  const calls = [];
  const record = (name, ...args) => calls.push([name, ...args]);
  const supabase = {
    calls,
    auth: {
      async getUser() {
        record("getUser");
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "no session" } };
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
      mfa: {
        async getAuthenticatorAssuranceLevel() {
          record("getAuthenticatorAssuranceLevel");
          return { data: levels, error: null };
        },
        async listFactors() {
          record("listFactors");
          return { data: { all: factors, totp: factors.filter((factor) => factor.factor_type === "totp") }, error: null };
        },
        async challengeAndVerify(args) {
          record("challengeAndVerify", args);
          return { data: {}, error: challengeError };
        },
        async enroll(args) {
          record("enroll", args);
          return { data: { id: "factor-new", totp: { qr_code: "data:image/svg+xml;utf8,<svg/>", secret: "SECRET" } }, error: null };
        },
        async unenroll(args) {
          record("unenroll", args);
          return { data: {}, error: null };
        },
      },
    },
  };
  return supabase;
}

export function status(overrides = {}) {
  return {
    userId: USER,
    accountExists: true,
    accountActive: true,
    emailVerified: true,
    profileComplete: true,
    policiesCurrent: true,
    isAdministrator: false,
    ...overrides,
  };
}

export const PUBLISHED = Object.freeze({
  termsOfUse: POLICY_VERSIONS.termsOfUse,
  privacyPolicy: POLICY_VERSIONS.privacyPolicy,
  termsOfUseSha256: POLICY_DIGESTS.termsOfUse,
  privacyPolicySha256: POLICY_DIGESTS.privacyPolicy,
});

export function fakeStore({ accountStatus = status(), policies = PUBLISHED, fail = null } = {}) {
  const calls = [];
  const method = (name, result) => async (...args) => {
    calls.push([name, ...args]);
    if (fail?.[name]) throw fail[name];
    return typeof result === "function" ? result(...args) : result;
  };
  return {
    calls,
    status: method("status", () => accountStatus),
    currentPolicies: method("currentPolicies", () => policies),
    register: method("register"),
    updateProfile: method("updateProfile"),
    acceptPolicy: method("acceptPolicy"),
    deleteAccount: method("deleteAccount"),
    grantAdministrator: method("grantAdministrator"),
    revokeAdministrator: method("revokeAdministrator"),
    recordAdministrativeAction: method("recordAdministrativeAction", 42),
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

export function deps(overrides = {}, { createResult = { userId: USER } } = {}) {
  const adminCalls = [];
  const created = [];
  return {
    supabase: fakeSupabase(),
    store: fakeStore(),
    config: { siteOrigin: "https://civita.network", registration: { mode: "open", allowlist: new Set() } },
    admin: {
      calls: adminCalls,
      created,
      async createUser(email, password) {
        created.push({ email, password });
        return createResult;
      },
      async deleteUser(userId) {
        adminCalls.push(userId);
      },
    },
    verifyPassword: async (email, password) => (password === "correct horse battery" ? USER : null),
    rateLimit: fakeRateLimit(),
    client: "203.0.113.7",
    now: NOW,
    ...overrides,
  };
}

export function sqlError(code) {
  return Object.assign(new Error(`SQLSTATE ${code}`), { code });
}
