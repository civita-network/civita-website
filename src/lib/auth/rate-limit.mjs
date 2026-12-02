// Authentication rate limiting over the RL-01 PostgreSQL service
// (infrastructure.consume_rate_limits, civita-infrastructure migration 20261204090000).
//
// Supabase Auth applies its IP-based limits to the address that calls it. The
// website calls Auth from Vercel functions, so those limits see Vercel's servers,
// not visitors. These limits identify visitors and accounts and are checked
// before every operation that reaches the Auth provider.
//
// Subjects are keyed pseudonyms: HMAC-SHA-256 under CIVITA_RATE_LIMIT_SECRET of the
// dimension and value. Raw addresses and emails never reach the database, and the
// keys cannot be recomputed or enumerated without the secret.

import { createHmac } from "node:crypto";
import { isIP } from "node:net";

// Policies per operation. `failureOnly` entries are checked before the operation
// without counting and are counted only when it fails (for example a wrong
// password), so legitimate successful use never consumes them.
export const OPERATION_LIMITS = Object.freeze({
  sign_in: [
    { policy: "auth.sign_in.client", dimension: "client" },
    { policy: "auth.sign_in.global", dimension: "global" },
    { policy: "auth.sign_in.account", dimension: "account", failureOnly: true },
  ],
  registration: [
    { policy: "auth.registration.client", dimension: "client" },
    { policy: "auth.registration.account", dimension: "account" },
    { policy: "auth.email.global", dimension: "global" },
  ],
  password_reset: [
    { policy: "auth.password_reset.client", dimension: "client" },
    { policy: "auth.password_reset.account", dimension: "account" },
    { policy: "auth.email.global", dimension: "global" },
  ],
  verification_resend: [
    { policy: "auth.verification_resend.client", dimension: "client" },
    { policy: "auth.verification_resend.account", dimension: "account" },
    { policy: "auth.email.global", dimension: "global" },
  ],
  // Secure email change sends a message to both addresses.
  email_change: [
    { policy: "auth.email_change.user", dimension: "user" },
    { policy: "auth.email.global", dimension: "global", cost: 2 },
  ],
  password_check: [
    { policy: "auth.password_check.client", dimension: "client" },
    { policy: "auth.password_check.user", dimension: "user", failureOnly: true },
  ],
  password_change: [{ policy: "auth.password_change.user", dimension: "user" }],
  mfa_verify: [
    { policy: "auth.mfa_verify.client", dimension: "client" },
    { policy: "auth.mfa_verify.user", dimension: "user", failureOnly: true },
  ],
  mfa_enroll: [{ policy: "auth.mfa_enroll.user", dimension: "user" }],
});

export class RateLimitUnavailable extends Error {
  constructor(cause) {
    super("Rate limiting is unavailable", { cause });
    this.name = "RateLimitUnavailable";
  }
}

// Requests without a trusted client address share this subject, so they are
// limited together rather than not at all.
export const UNIDENTIFIED_CLIENT = "unidentified";

function expandIpv6(address) {
  let value = address.toLowerCase().split("%")[0];
  const mapped = value.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) {
    const octets = mapped[2].split(".").map(Number);
    value = `${mapped[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const [head, tail] = value.includes("::") ? value.split("::") : [value, null];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return groups.map((group) => group.padStart(4, "0"));
}

// One subject per IPv4 address, and per /64 for IPv6, which is the smallest
// network normally assigned to one customer. IPv4-mapped IPv6 counts as IPv4.
export function clientSubject(address) {
  const kind = isIP(address);
  if (kind === 4) return address;
  if (kind !== 6) return null;
  const groups = expandIpv6(address);
  if (groups.slice(0, 6).join(":") === "0000:0000:0000:0000:0000:ffff") {
    const [a, b] = [parseInt(groups[6], 16), parseInt(groups[7], 16)];
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

// The trusted visitor address, or null.
//
// On Vercel only `x-vercel-forwarded-for`, which Vercel's edge sets from the
// connecting client, is used. Client-supplied `x-forwarded-for`, `x-real-ip`,
// `forwarded`, and similar headers are never trusted. The value must be one
// valid address; anything else, such as a forwarding chain, is treated as
// unidentified. Outside Vercel there is no trusted address, except a test header
// named by CIVITA_TRUSTED_CLIENT_IP_HEADER for local development and testing.
let warnedUnidentified = false;

export function trustedClientAddress(headers, env = process.env) {
  const address = readTrustedClientAddress(headers, env);
  // On a production deployment every request should carry a trusted address.
  // Warn once per server instance so a missing platform header is noticed;
  // the request is still limited through the shared unidentified subject.
  if (!address && env.NODE_ENV === "production" && !warnedUnidentified) {
    warnedUnidentified = true;
    console.warn("[civita-auth] request without a trusted client address; using the shared unidentified rate-limit subject");
  }
  return address;
}

function readTrustedClientAddress(headers, env) {
  let raw = null;
  if (env.VERCEL === "1") {
    raw = headers.get("x-vercel-forwarded-for");
  } else if (env.CIVITA_TRUSTED_CLIENT_IP_HEADER && (env.NODE_ENV !== "production" || env.CIVITA_AUTH_ALLOW_LOCAL === "1")) {
    raw = headers.get(env.CIVITA_TRUSTED_CLIENT_IP_HEADER);
  }
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.includes(",") || value.includes(" ")) return null;
  return clientSubject(value);
}

export function normalizeAccount(email) {
  return typeof email === "string" ? email.normalize("NFC").trim().toLowerCase() : "";
}

export function pseudonym(secret, dimension, value) {
  const digest = createHmac("sha256", secret).update(`civita-rate-limit\0${dimension}\0${value}`, "utf8").digest("base64url");
  return `${dimension}:${digest}`;
}

function subjectFor(secret, dimension, subjects) {
  switch (dimension) {
    case "global":
      return "global";
    case "client":
      return pseudonym(secret, "client", subjects.client ?? UNIDENTIFIED_CLIENT);
    case "account": {
      const account = normalizeAccount(subjects.account);
      return account ? pseudonym(secret, "account", account) : null;
    }
    case "user":
      return subjects.user ? pseudonym(secret, "user", subjects.user) : null;
    default:
      throw new Error(`Unknown rate-limit dimension ${dimension}`);
  }
}

// `query(text, values)` runs on the civita_app connection.
export function createRateLimiter({ query, secret }) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("A rate-limit secret of at least 32 characters is required");

  async function consume(entries) {
    if (entries.length === 0) return { allowed: true, retryAfter: 0 };
    let rows;
    try {
      ({ rows } = await query(
        "SELECT policy_name, allowed, retry_after_seconds FROM infrastructure.consume_rate_limits($1::text[], $2::text[], $3::integer[])",
        [entries.map((entry) => entry.policy), entries.map((entry) => entry.subject), entries.map((entry) => entry.cost)],
      ));
    } catch (error) {
      throw new RateLimitUnavailable(error);
    }
    if (!Array.isArray(rows) || rows.length !== entries.length) throw new RateLimitUnavailable();
    const denied = rows.filter((row) => row.allowed !== true);
    return { allowed: denied.length === 0, retryAfter: Math.max(0, ...denied.map((row) => Number(row.retry_after_seconds) || 1)) };
  }

  function entriesFor(operation, subjects, phase) {
    const limits = OPERATION_LIMITS[operation];
    if (!limits) throw new Error(`Unknown rate-limited operation ${operation}`);
    return limits
      .filter((limit) => phase === "check" || limit.failureOnly)
      .map((limit) => ({
        policy: limit.policy,
        subject: subjectFor(secret, limit.dimension, subjects),
        cost: phase === "failure" ? 1 : limit.failureOnly ? 0 : (limit.cost ?? 1),
      }))
      .filter((entry) => entry.subject);
  }

  return {
    // Counts the attempt and checks every limit. Call before the protected operation.
    check: (operation, subjects) => consume(entriesFor(operation, subjects, "check")),
    // Records a failed attempt against the failure-only limits.
    fail: async (operation, subjects) => {
      await consume(entriesFor(operation, subjects, "failure"));
    },
  };
}

export function retryMessage(seconds) {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? "Too many attempts. Try again in a minute." : `Too many attempts. Try again in ${minutes} minutes.`;
}
