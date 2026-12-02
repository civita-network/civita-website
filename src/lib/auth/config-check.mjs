// Read-only verification of the authentication configuration, used by
// scripts/check-auth-config.mjs during controlled activation. Results never
// include secret values.

import { X509Certificate } from "node:crypto";
import { authConfiguration, registrationPolicy } from "./config.mjs";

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

  const registration = registrationPolicy(env);
  results.push(check("Registration is not open", registration.mode !== "open", `mode ${registration.mode}, ${registration.allowlist.size} designated address(es)`));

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
  (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()) AS ssl,
  pg_catalog.current_setting('server_version') AS server_version,
  pg_catalog.to_regprocedure('infrastructure.get_account_status(uuid)') IS NOT NULL AS authentication_migration,
  pg_catalog.to_regprocedure('infrastructure.consume_rate_limits(text[],text[],integer[])') IS NOT NULL AS rate_limit_migration,
  pg_catalog.has_function_privilege('infrastructure.consume_rate_limits(text[],text[],integer[])', 'EXECUTE') AS can_rate_limit,
  NOT pg_catalog.has_schema_privilege('experimental_database', 'USAGE') AS no_experimental_access,
  NOT pg_catalog.has_table_privilege('infrastructure.audit_events', 'SELECT') AS no_audit_read`;

const POLICY_SQL = `SELECT DISTINCT ON (document_type) document_type, version, content_sha256
  FROM infrastructure.policy_documents WHERE effective_at <= pg_catalog.now()
  ORDER BY document_type, effective_at DESC`;

// Runs only reads inside a READ ONLY transaction on the website's own connection.
export async function checkDatabase(client) {
  await client.query("BEGIN READ ONLY");
  try {
    const { rows: [row] } = await client.query(DATABASE_SQL);
    const results = [
      check("Connected over TLS", row.ssl === true),
      check("Login role is a member of civita_app", row.in_civita_app === true, `role ${row.login_role}`),
      check("Login role is not a superuser", row.is_superuser === false),
      check("Authentication migration is applied", row.authentication_migration === true),
      check("Rate-limiting migration is applied", row.rate_limit_migration === true),
      check("Login role can consume rate limits", row.rate_limit_migration && row.can_rate_limit === true),
      check("Login role has no experimental_database access", row.no_experimental_access === true),
      check("Login role cannot read the audit log", !row.authentication_migration || row.no_audit_read === true),
    ];
    let policies = [];
    if (row.authentication_migration) ({ rows: policies } = await client.query(POLICY_SQL));
    return { results, serverVersion: row.server_version, policies };
  } finally {
    await client.query("ROLLBACK");
  }
}
