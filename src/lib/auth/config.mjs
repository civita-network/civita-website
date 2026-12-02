// Authentication configuration (CIVITA-ADR-INF-0004).
//
// Authentication stays disabled unless CIVITA_AUTH_ENABLED=1 and every required
// server-side setting is present and well formed. While disabled, account pages
// return 404, the session endpoint reports `enabled: false`, and navigation shows
// no account controls. Public pages never depend on this configuration.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLocalHost(hostname) {
  return LOCAL_HOSTS.has(hostname);
}

function parseHttpsUrl(value, { allowLocalHttp }) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.protocol === "https:") return url;
    if (allowLocalHttp && url.protocol === "http:" && isLocalHost(url.hostname)) return url;
    return null;
  } catch {
    return null;
  }
}

function parseDatabase(env, allowLocal) {
  let url;
  try {
    url = new URL(env.CIVITA_DATABASE_URL);
  } catch {
    return null;
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return null;
  // TLS settings come from CIVITA_DATABASE_CA_CERT, never from the connection string.
  if (url.searchParams.has("sslmode") || url.searchParams.has("ssl")) return null;
  const ca = env.CIVITA_DATABASE_CA_CERT?.trim();
  if (ca) {
    if (!ca.includes("-----BEGIN CERTIFICATE-----")) return null;
    return { connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
  }
  // Plain connections are accepted only for a disposable local test database.
  if (allowLocal && env.CIVITA_DATABASE_SSL === "disable" && isLocalHost(url.hostname)) {
    return { connectionString: url.href, ssl: false };
  }
  return null;
}

// Self-registration through the website is disabled in production. It can be
// enabled only for local development and testing (CIVITA_REGISTRATION=local on a
// non-production or explicitly local deployment). Production accounts are
// provisioned manually through the Supabase dashboard.
export function registrationPolicy(env = process.env) {
  const local = env.NODE_ENV !== "production" || env.CIVITA_AUTH_ALLOW_LOCAL === "1";
  return { mode: env.CIVITA_REGISTRATION === "local" && local ? "local" : "closed" };
}

export function registrationAllowed(policy) {
  return policy.mode === "local";
}

// Shared accounts (for example the generic development account) are used by
// several collaborators. Their credentials are managed only by the maintainer, so
// the website does not let them change the password or delete the account.
export function sharedAccounts(env = process.env) {
  return new Set(
    (env.CIVITA_SHARED_ACCOUNT_EMAILS ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isSharedAccount(config, email) {
  return typeof email === "string" && config.sharedAccounts.has(email.trim().toLowerCase());
}

export function authConfiguration(env = process.env) {
  if (env.CIVITA_AUTH_ENABLED !== "1") return null;
  const allowLocal = env.NODE_ENV !== "production" || env.CIVITA_AUTH_ALLOW_LOCAL === "1";

  const supabaseUrl = parseHttpsUrl(env.SUPABASE_URL, { allowLocalHttp: allowLocal });
  const siteUrl = parseHttpsUrl(env.SITE_URL || "https://civita.network", { allowLocalHttp: allowLocal });
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  const database = parseDatabase(env, allowLocal);
  // Key for rate-limit pseudonyms (rate-limit.mjs). At least 32 characters.
  const rateLimitSecret = env.CIVITA_RATE_LIMIT_SECRET?.trim();
  if (!supabaseUrl || supabaseUrl.pathname !== "/" || !siteUrl || !publishableKey || !secretKey || !database) return null;
  if (!rateLimitSecret || rateLimitSecret.length < 32) return null;

  return {
    supabaseUrl: supabaseUrl.origin,
    publishableKey,
    secretKey,
    siteOrigin: siteUrl.origin,
    database,
    rateLimitSecret,
    registration: registrationPolicy(env),
    sharedAccounts: sharedAccounts(env),
  };
}

// Only relative, same-site paths are accepted as post-authentication destinations.
export function safeNextPath(value, fallback = "/account") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const url = new URL(value, "https://civita.invalid");
    if (url.origin !== "https://civita.invalid") return fallback;
    return url.pathname + url.search;
  } catch {
    return fallback;
  }
}
