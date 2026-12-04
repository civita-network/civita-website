// Run against a local production build. Every legacy activation flag is set;
// only synthetic configuration and blocked outbound connections are used.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { authConfiguration } from "../../src/lib/auth/config.mjs";
import { configuration } from "../../src/lib/geometry-submissions/storage.mjs";

const lease = createServer().listen(0, "127.0.0.1");
await once(lease, "listening");
const { port } = lease.address();
await new Promise((resolve) => lease.close(resolve));
const base = `http://127.0.0.1:${port}`;
const env = {
  PATH: process.env.PATH,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  CIVITA_AUTH_ENABLED: "1",
  CIVITA_AUTH_ALLOW_LOCAL: "1",
  CIVITA_REGISTRATION: "local",
  CIVITA_DATABASE_URL: "postgres://mock:mock@127.0.0.1:1/mock",
  CIVITA_DATABASE_SSL: "disable",
  CIVITA_RATE_LIMIT_SECRET: "synthetic-auth-rate-limit-secret",
  SITE_URL: base,
  SUPABASE_URL: "http://localhost:1",
  SUPABASE_PUBLISHABLE_KEY: "mock-publishable",
  SUPABASE_SECRET_KEY: "mock-secret",
  GEOMETRY_SUBMISSIONS_ENABLED: "1",
  GEOMETRY_GITHUB_TOKEN: "mock-github",
  GEOMETRY_RATE_LIMIT_URL: "https://mock.upstash.io",
  GEOMETRY_RATE_LIMIT_TOKEN: "mock-upstash",
  GEOMETRY_RATE_LIMIT_SECRET: "synthetic-geometry-rate-limit-secret",
};
assert.ok(authConfiguration(env), "legacy authentication configuration is complete");
assert.ok(configuration(env), "legacy intake configuration is complete");

const blockFetch = `
const originalFetch = globalThis.fetch;
globalThis.fetch = (resource, options) => {
  const url = new URL(resource.url ?? resource);
  if (url.origin === ${JSON.stringify(base)}) return originalFetch(resource, options);
  console.error("UNEXPECTED SERVICE FETCH", url.origin);
  throw new Error("Local suspension test blocked a service call");
};
`;
const child = spawn(process.execPath, [
  "--import", `data:text/javascript,${encodeURIComponent(blockFetch)}`,
  "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port),
], { cwd: fileURLToPath(new URL("../..", import.meta.url)), env });
let logs = "";
child.stdout.on("data", chunk => { logs += chunk; });
child.stderr.on("data", chunk => { logs += chunk; });

async function get(path, options = {}) {
  return fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(5000), ...options });
}

const cookie = "sb-localhost-auth-token=synthetic-retained-session";

try {
  for (let attempt = 0; ; attempt++) {
    if (child.exitCode !== null || attempt >= 50) throw new Error(`Website did not start.\n${logs}`);
    if (await get("/").then(response => response.ok, () => false)) break;
    await delay(100);
  }

  const pages = ["/login", "/register", "/register/verify", "/forgot-password",
    "/account", "/account/delete", "/account/deleted", "/account/password"];
  for (const path of pages) {
    for (const headers of [{ cookie }, { cookie, RSC: "1", "Next-Router-Prefetch": "1" }]) {
      const response = await get(path, { headers });
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.has("set-cookie"), false, path);
      assert.equal(response.headers.get("cache-control"), "private, no-store", path);
    }
  }

  for (const path of ["/auth/confirm?type=recovery&token_hash=mock", "/auth/callback?code=mock",
    "/api/account/session", "/api/contributions/access"]) {
    const response = await get(path, { headers: { cookie } });
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.has("set-cookie"), false, path);
  }

  for (const operation of ["sign-in", "register", "verification-resend", "password-reset", "password-change", "delete-account", "sign-out"]) {
    const response = await get(`/api/account/${operation}`, {
      method: "POST", headers: { cookie, origin: base, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "mock@example.invalid", password: "synthetic-password" }),
    });
    assert.equal(response.status, 404, operation);
    assert.equal(response.headers.has("set-cookie"), false, operation);
  }

  const availability = await get("/api/geometry-submissions", { headers: { cookie } });
  assert.equal(availability.status, 200);
  assert.equal(availability.headers.get("cache-control"), "no-store");
  assert.equal(availability.headers.has("set-cookie"), false);
  assert.deepEqual(await availability.json(), { enabled: false, namePattern: "^[a-z][a-z0-9]*(_[a-z0-9]+)*$" });

  for (const suffix of ["", "?check=1"]) {
    // Send headers only. A handler that waits for a multipart body will time out.
    const status = await new Promise((resolve, reject) => {
      const upload = request(base + "/api/geometry-submissions" + suffix, {
        method: "POST",
        headers: {
          cookie, origin: "https://civita.network",
          "Content-Type": "multipart/form-data; boundary=mock",
          "Content-Length": "512",
          "Idempotency-Key": "SUB-GEO-2026-12345678-1234-4234-8234-123456789abc",
        },
      }, response => {
        response.resume();
        response.once("end", () => { resolve(response.statusCode); upload.destroy(); });
      });
      upload.on("error", reject);
      upload.setTimeout(5000, () => upload.destroy(new Error("Upload did not reject before the body arrived")));
      upload.flushHeaders();
    });
    assert.equal(status, 503, suffix);
  }

  for (const path of ["/", "/explore", "/documentation", "/contribute", "/policies/terms-of-use"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.doesNotMatch(await response.text(), /href="\/(login|register|account|forgot-password)\b/i, path);
  }
  const browser = await get("/civita-browser/index.html");
  assert.equal(browser.status, 200);
  const markup = await browser.text();
  assert.match(markup, /geometry_library\.json/);
  assert.doesNotMatch(markup, /Suggest New Geometry|id="geometry-form"|geometry-contribution\.mjs|href="\/login\b/);
  assert.equal((await get("/civita-browser/resource-links.js")).status, 200);
  assert.doesNotMatch(logs, /UNEXPECTED SERVICE FETCH/);
  console.log("Website suspension, early upload rejection, no outbound service fetches, and public resource checks passed.");
} finally {
  child.kill();
}
