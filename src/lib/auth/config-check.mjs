// Read-only verification of the authentication configuration, used by
// scripts/check-auth-config.mjs during controlled activation. Results never
// include secret values.

import { X509Certificate } from "node:crypto";
import { checkServerIdentity } from "node:tls";
import { authConfiguration, registrationPolicy, sharedAccounts } from "./config.mjs";

const REQUIRED = [
  "CIVITA_AUTH_ENABLED",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "CIVITA_DATABASE_URL",
  "CIVITA_DATABASE_CA_CERT",
  "CIVITA_RATE_LIMIT_SECRET",
];

function check(name, ok, detail = "") {
  return { name, ok: Boolean(ok), detail };
}

// Diagnostic information: reported, never counted as a pass or a failure.
function info(name, detail) {
  return { name, ok: true, info: true, detail };
}

// Environment checks: everything the website needs before it enables accounts.
export function checkEnvironment(env) {
  const results = REQUIRED.map((key) => check(`${key} is set`, typeof env[key] === "string" && env[key].trim() !== ""));
  results.push(check("CIVITA_AUTH_ENABLED is 1", env.CIVITA_AUTH_ENABLED === "1"));
  results.push(check("CIVITA_AUTH_ALLOW_LOCAL is not set", !env.CIVITA_AUTH_ALLOW_LOCAL, "local-only relaxation"));
  results.push(check("CIVITA_TRUSTED_CLIENT_IP_HEADER is not set", !env.CIVITA_TRUSTED_CLIENT_IP_HEADER, "test-only header"));
  results.push(check("CIVITA_RATE_LIMIT_SECRET has at least 32 characters", (env.CIVITA_RATE_LIMIT_SECRET?.trim().length ?? 0) >= 32));
  results.push(check("SUPABASE_SECRET_KEY differs from the publishable key", env.SUPABASE_SECRET_KEY && env.SUPABASE_SECRET_KEY !== env.SUPABASE_PUBLISHABLE_KEY));

  let database = null;
  try {
    database = new URL(env.CIVITA_DATABASE_URL);
  } catch {
    // Reported below.
  }
  results.push(check("CIVITA_DATABASE_URL is a PostgreSQL URL without sslmode", database && /^postgres(ql)?:$/.test(database.protocol) && !database.searchParams.has("sslmode") && !database.searchParams.has("ssl")));
  results.push(check("CIVITA_DATABASE_URL does not use the postgres superuser", database && !/^postgres(\.|$)/.test(decodeURIComponent(database.username))));

  let certificate = null;
  try {
    certificate = new X509Certificate(env.CIVITA_DATABASE_CA_CERT ?? "");
  } catch {
    // Reported below.
  }
  results.push(check("CIVITA_DATABASE_CA_CERT is a valid certificate", certificate, certificate ? `subject ${certificate.subject.replaceAll("\n", ", ")}` : ""));
  results.push(check("CIVITA_DATABASE_CA_CERT has not expired", certificate && new Date(certificate.validTo) > new Date(), certificate ? `valid to ${certificate.validTo}` : ""));

  results.push(check("Self-registration is disabled", registrationPolicy({ ...env, NODE_ENV: "production" }).mode === "closed" && env.CIVITA_REGISTRATION !== "local", env.CIVITA_REGISTRATION ? `CIVITA_REGISTRATION=${env.CIVITA_REGISTRATION}` : "closed"));
  const shared = sharedAccounts(env);
  results.push(check("Shared accounts are listed in CIVITA_SHARED_ACCOUNT_EMAILS", shared.size > 0, `${shared.size} shared account(s)`));

  const config = authConfiguration({ ...env, NODE_ENV: "production" });
  results.push(check("The website would enable authentication with this configuration", config, config ? `site ${config.siteOrigin}` : "authentication would stay disabled"));
  return { results, config };
}

// Public Auth settings (GET /auth/v1/settings with the publishable key).
export function checkAuthSettings(settings) {
  const external = settings?.external ?? {};
  const others = Object.entries(external).filter(([provider, on]) => provider !== "email" && on).map(([provider]) => provider);
  return [
    check("Supabase public sign-up is disabled", settings?.disable_signup === true),
    check("Email confirmation is required", settings?.mailer_autoconfirm === false),
    check("Email and password sign-in is enabled", external.email === true),
    check("No other sign-in providers are enabled", settings?.external && others.length === 0, others.join(", ")),
  ];
}

const DATABASE_SQL = `SELECT
  current_user AS login_role,
  pg_catalog.pg_has_role(current_user, 'civita_app', 'MEMBER') AS in_civita_app,
  (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) AS is_superuser,
  (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()) AS backend_ssl,
  pg_catalog.current_setting('server_version') AS server_version,
  pg_catalog.has_schema_privilege('infrastructure', 'USAGE') AS application_role_migration,
  pg_catalog.to_regprocedure('infrastructure.consume_rate_limits(text[],text[],integer[])') IS NOT NULL AS rate_limit_migration,
  pg_catalog.has_function_privilege('infrastructure.consume_rate_limits(text[],text[],integer[])', 'EXECUTE') AS can_rate_limit,
  NOT pg_catalog.has_schema_privilege('experimental_database', 'USAGE') AS no_experimental_access,
  NOT pg_catalog.has_schema_privilege('auth', 'USAGE') AS no_auth_access`;

// TLS on the website's own connection, judged from the client's socket: the
// connection must be encrypted, its certificate chain must verify against the
// configured CA, and the certificate must match the database hostname. Server-side
// views such as pg_stat_ssl describe the backend session, which behind the
// Supavisor pooler is the pooler's own connection to PostgreSQL, so they are not
// evidence of this connection.
export function checkClientTls({ socket, host, ssl }) {
  const problems = [];
  if (!ssl || typeof ssl !== "object" || !ssl.ca) problems.push("no pinned CA configured");
  if (ssl?.rejectUnauthorized !== true) problems.push("certificate verification not required");
  if (!socket || socket.encrypted !== true) problems.push("connection not encrypted");
  else {
    if (socket.authorized !== true) problems.push(`certificate chain not verified${socket.authorizationError ? ` (${socket.authorizationError.code ?? socket.authorizationError})` : ""}`);
    const peer = typeof socket.getPeerCertificate === "function" ? socket.getPeerCertificate() : null;
    if (!host) problems.push("no database hostname");
    else if (!peer || !Object.keys(peer).length) problems.push("no server certificate");
    else {
      const identityError = checkServerIdentity(host, peer);
      if (identityError) problems.push(`certificate does not match ${host} (${identityError.code ?? "mismatch"})`);
    }
  }
  const protocol = socket?.encrypted === true && typeof socket.getProtocol === "function" ? socket.getProtocol() : null;
  if (protocol && !/^TLSv1\.[23]$/.test(protocol)) problems.push(`protocol ${protocol}`);
  return check(
    "Connected over TLS with a verified certificate and hostname",
    problems.length === 0,
    problems.length ? problems.join("; ") : `${protocol ?? "TLS"} to ${host}, chain verified against CIVITA_DATABASE_CA_CERT`,
  );
}

// Explains failures of the certificate-verified connection without printing the
// connection string.
export function describeConnectionError(error) {
  const code = error?.code ?? error?.name ?? "error";
  const reasons = {
    SELF_SIGNED_CERT_IN_CHAIN: "certificate chain does not verify against CIVITA_DATABASE_CA_CERT",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "certificate chain does not verify against CIVITA_DATABASE_CA_CERT",
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "certificate chain does not verify against CIVITA_DATABASE_CA_CERT",
    DEPTH_ZERO_SELF_SIGNED_CERT: "self-signed server certificate",
    CERT_HAS_EXPIRED: "server certificate has expired",
    ERR_TLS_CERT_ALTNAME_INVALID: "certificate does not match the database hostname",
  };
  return reasons[code] ? `${code}: ${reasons[code]}` : code;
}

// Runs only reads inside a READ ONLY transaction on the website's own connection.
// `tls` describes that connection: { socket, host, ssl } (see checkClientTls).
export async function checkDatabase(client, tls = {}) {
  await client.query("BEGIN READ ONLY");
  try {
    const { rows: [row] } = await client.query(DATABASE_SQL);
    const results = [
      checkClientTls(tls),
      check("Login role is a member of civita_app", row.in_civita_app === true, `role ${row.login_role}`),
      check("Login role is not a superuser", row.is_superuser === false),
      check("Application role migration is applied", row.application_role_migration === true),
      check("Rate-limiting migration is applied", row.rate_limit_migration === true),
      check("Login role can consume rate limits", row.rate_limit_migration && row.can_rate_limit === true),
      check("Login role has no experimental_database access", row.no_experimental_access === true),
      check("Login role has no access to Supabase Auth data", row.no_auth_access === true),
      info(
        "PostgreSQL backend session TLS (pg_stat_ssl)",
        `${row.backend_ssl === true ? "encrypted" : row.backend_ssl === false ? "not encrypted" : "unknown"}; behind the Supavisor pooler this is the pooler's connection to PostgreSQL, not the website's connection`,
      ),
    ];
    return { results, serverVersion: row.server_version };
  } finally {
    await client.query("ROLLBACK");
  }
}
