import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import net from "node:net";
import test from "node:test";
import tls from "node:tls";
import { checkAuthSettings, checkClientTls, checkDatabase, checkEnvironment, describeConnectionError } from "../src/lib/auth/config-check.mjs";

// Test-only certificates (tests/fixtures/tls): a CA trusted nowhere, a server
// certificate for localhost/127.0.0.1 signed by it, and an unrelated CA.
const fixture = (name) => readFileSync(new URL(`./fixtures/tls/${name}`, import.meta.url), "utf8");
const TEST_CA = fixture("test-ca.pem");
const OTHER_CA = fixture("other-ca.pem");
const VERIFIED = { ca: TEST_CA, rejectUnauthorized: true };

async function withTlsServer(run) {
  const server = tls.createServer({ key: fixture("server.key"), cert: fixture("server.pem") }, (socket) => socket.on("error", () => {}));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// Resolves with the connected socket, or rejects with the TLS error.
function connectTls(port, options) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: "127.0.0.1", port, servername: "localhost", ...options }, () => resolve(socket));
    socket.once("error", reject);
  });
}

const GOOD_ROW = { login_role: "civita_website", in_civita_app: true, is_superuser: false, backend_ssl: false, server_version: "17.12", application_role_migration: true, rate_limit_migration: true, can_rate_limit: true, no_experimental_access: true, no_auth_access: true };
function fakeClient(row, statements = []) {
  return {
    async query(text) {
      statements.push(text.trim().split(/\s+/).slice(0, 2).join(" "));
      return text.includes("login_role") ? { rows: [row] } : { rows: [] };
    },
  };
}
const verifiedSocket = {
  encrypted: true,
  authorized: true,
  authorizationError: null,
  getProtocol: () => "TLSv1.3",
  getPeerCertificate: () => ({ subject: { CN: "*.pooler.supabase.com" }, subjectaltname: "DNS:*.pooler.supabase.com, DNS:pooler.supabase.com" }),
};
const POOLER = "aws-2-us-east-1.pooler.supabase.com";

test("environment checks report missing values without printing them", () => {
  const { results, config } = checkEnvironment({});
  assert.equal(config, null);
  assert.ok(results.some((result) => result.name === "SUPABASE_SECRET_KEY is set" && !result.ok));
  assert.ok(results.find((result) => result.name === "Self-registration is disabled").ok, "closed by default");
});

test("environment checks flag unsafe production settings", () => {
  const env = {
    CIVITA_AUTH_ENABLED: "1",
    CIVITA_AUTH_ALLOW_LOCAL: "1",
    CIVITA_TRUSTED_CLIENT_IP_HEADER: "x-test",
    CIVITA_REGISTRATION: "local",
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "same",
    SUPABASE_SECRET_KEY: "same",
    CIVITA_DATABASE_URL: "postgresql://postgres.ref@pooler.example.test:6543/postgres?sslmode=require",
    CIVITA_DATABASE_CA_CERT: "not a certificate",
    CIVITA_RATE_LIMIT_SECRET: "short",
  };
  const failed = checkEnvironment(env).results.filter((result) => !result.ok).map((result) => result.name);
  for (const name of [
    "CIVITA_AUTH_ALLOW_LOCAL is not set",
    "CIVITA_TRUSTED_CLIENT_IP_HEADER is not set",
    "Self-registration is disabled",
    "Shared accounts are listed in CIVITA_SHARED_ACCOUNT_EMAILS",
    "SUPABASE_SECRET_KEY differs from the publishable key",
    "CIVITA_DATABASE_URL is a PostgreSQL URL without sslmode",
    "CIVITA_DATABASE_URL does not use the postgres superuser",
    "CIVITA_DATABASE_CA_CERT is a valid certificate",
    "CIVITA_RATE_LIMIT_SECRET has at least 32 characters",
    "The website would enable authentication with this configuration",
  ]) assert.ok(failed.includes(name), name);
  const text = JSON.stringify(checkEnvironment(env));
  assert.doesNotMatch(text, /same|short/, "values are never reported");
});

test("Auth settings checks require disabled sign-up, confirmation, and email only", () => {
  const good = { disable_signup: true, mailer_autoconfirm: false, external: { email: true, google: false, anonymous_users: false, phone: false } };
  assert.ok(checkAuthSettings(good).every((result) => result.ok));
  const bad = checkAuthSettings({ disable_signup: false, mailer_autoconfirm: true, external: { email: true, anonymous_users: true, github: true } });
  assert.deepEqual(bad.map((result) => result.ok), [false, false, true, false]);
  assert.match(bad[3].detail, /anonymous_users, github/);
  assert.ok(checkAuthSettings(null).every((result) => !result.ok));
});

test("database checks run read-only and roll back", async () => {
  const statements = [];
  const { results } = await checkDatabase(fakeClient(GOOD_ROW, statements), { socket: verifiedSocket, host: POOLER, ssl: VERIFIED });
  assert.ok(results.every((result) => result.ok));
  assert.equal(results.filter((result) => !result.info).length, 8, "eight counted database checks");
  assert.equal(statements[0], "BEGIN READ");
  assert.equal(statements.at(-1), "ROLLBACK");
  assert.ok(statements.slice(1, -1).every((statement) => statement.startsWith("SELECT")));
});

test("database privilege checks still fail independently of TLS", async () => {
  const row = { ...GOOD_ROW, in_civita_app: false, is_superuser: true, can_rate_limit: false, no_experimental_access: false, no_auth_access: false };
  const { results } = await checkDatabase(fakeClient(row), { socket: verifiedSocket, host: POOLER, ssl: VERIFIED });
  const failed = results.filter((result) => !result.ok).map((result) => result.name);
  assert.deepEqual(failed, [
    "Login role is a member of civita_app",
    "Login role is not a superuser",
    "Login role can consume rate limits",
    "Login role has no experimental_database access",
    "Login role has no access to Supabase Auth data",
  ]);
});

test("backend pg_stat_ssl is diagnostic only and never stands in for client TLS", async () => {
  // Pooler-internal hop unencrypted, website connection verified: passes, reported as info.
  let { results } = await checkDatabase(fakeClient({ ...GOOD_ROW, backend_ssl: false }), { socket: verifiedSocket, host: POOLER, ssl: VERIFIED });
  const diagnostic = results.find((result) => result.info);
  assert.match(diagnostic.name, /pg_stat_ssl/);
  assert.match(diagnostic.detail, /^not encrypted; .*not the website's connection/);
  assert.ok(results.find((result) => result.name.startsWith("Connected over TLS")).ok);

  // Backend reports TLS but the website connection is plain: fails.
  ({ results } = await checkDatabase(fakeClient({ ...GOOD_ROW, backend_ssl: true }), { socket: { encrypted: false }, host: POOLER, ssl: VERIFIED }));
  const tlsCheck = results.find((result) => result.name.startsWith("Connected over TLS"));
  assert.equal(tlsCheck.ok, false);
  assert.match(tlsCheck.detail, /connection not encrypted/);
  assert.match(results.find((result) => result.info).detail, /^encrypted;/);

  // No TLS information at all: fails.
  ({ results } = await checkDatabase(fakeClient(GOOD_ROW)));
  assert.equal(results[0].ok, false);
});

test("client TLS check requires pinned-CA verification to be configured", () => {
  const result = (ssl) => checkClientTls({ socket: verifiedSocket, host: POOLER, ssl });
  assert.ok(result(VERIFIED).ok);
  assert.match(result({ ca: TEST_CA, rejectUnauthorized: false }).detail, /certificate verification not required/);
  assert.match(result({ ca: TEST_CA }).detail, /certificate verification not required/);
  assert.match(result({ rejectUnauthorized: true }).detail, /no pinned CA configured/);
  assert.equal(result(false).ok, false);
  assert.equal(result(undefined).ok, false);
});

test("client TLS check rejects old protocols and missing certificates", () => {
  assert.match(checkClientTls({ socket: { ...verifiedSocket, getProtocol: () => "TLSv1.1" }, host: POOLER, ssl: VERIFIED }).detail, /protocol TLSv1\.1/);
  assert.match(checkClientTls({ socket: { ...verifiedSocket, getPeerCertificate: () => ({}) }, host: POOLER, ssl: VERIFIED }).detail, /no server certificate/);
  assert.match(checkClientTls({ socket: verifiedSocket, host: "", ssl: VERIFIED }).detail, /no database hostname/);
});

test("client TLS check passes a real handshake verified against the pinned CA", async () => {
  await withTlsServer(async (port) => {
    const socket = await connectTls(port, { ca: TEST_CA, rejectUnauthorized: true });
    try {
      const result = checkClientTls({ socket, host: "localhost", ssl: VERIFIED });
      assert.ok(result.ok, result.detail);
      assert.match(result.detail, /^TLSv1\.[23] to localhost, chain verified/);
    } finally {
      socket.destroy();
    }
  });
});

test("client TLS check fails a real handshake whose chain does not verify", async () => {
  await withTlsServer(async (port) => {
    // Test harness only: accept the handshake so the checker sees an unverified socket.
    for (const ca of [OTHER_CA, undefined]) {
      const socket = await connectTls(port, { ca, rejectUnauthorized: false });
      try {
        assert.equal(socket.authorized, false);
        const result = checkClientTls({ socket, host: "localhost", ssl: VERIFIED });
        assert.equal(result.ok, false);
        assert.match(result.detail, /certificate chain not verified \(\w+/);
      } finally {
        socket.destroy();
      }
    }
  });
});

test("client TLS check fails a verified certificate for a different hostname", async () => {
  await withTlsServer(async (port) => {
    const socket = await connectTls(port, { ca: TEST_CA, rejectUnauthorized: true });
    try {
      const result = checkClientTls({ socket, host: POOLER, ssl: VERIFIED });
      assert.equal(result.ok, false);
      assert.match(result.detail, new RegExp(`certificate does not match ${POOLER.replaceAll(".", "\\.")} \\(ERR_TLS_CERT_ALTNAME_INVALID\\)`));
    } finally {
      socket.destroy();
    }
  });
});

test("client TLS check fails an unencrypted socket", async () => {
  const server = net.createServer((socket) => socket.end());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const socket = net.connect(server.address().port, "127.0.0.1");
  await new Promise((resolve) => socket.once("connect", resolve));
  try {
    const result = checkClientTls({ socket, host: "localhost", ssl: VERIFIED });
    assert.equal(result.ok, false);
    assert.match(result.detail, /connection not encrypted/);
  } finally {
    socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("verified connections refuse untrusted chains and wrong hostnames with explained errors", async () => {
  await withTlsServer(async (port) => {
    const untrusted = await connectTls(port, { ca: OTHER_CA, rejectUnauthorized: true }).then(() => null, (error) => error);
    assert.ok(untrusted, "an unrelated CA is refused");
    assert.match(describeConnectionError(untrusted), /does not verify against CIVITA_DATABASE_CA_CERT|self-signed/);

    const wrongHost = await connectTls(port, { ca: TEST_CA, rejectUnauthorized: true, servername: "pooler.example.test" }).then(() => null, (error) => error);
    assert.ok(wrongHost, "a hostname mismatch is refused");
    assert.equal(describeConnectionError(wrongHost), "ERR_TLS_CERT_ALTNAME_INVALID: certificate does not match the database hostname");
  });
  assert.equal(describeConnectionError({ code: "ECONNREFUSED" }), "ECONNREFUSED");
  assert.equal(describeConnectionError(undefined), "error");
});
