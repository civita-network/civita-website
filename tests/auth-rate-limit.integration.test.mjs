// Rate limiting against the real RL-01 functions on a disposable local database
// (civita-infrastructure migration 20261204090000), through a temporary login role
// in civita_app, as the website connects. Refuses non-local hosts.
//
//   CIVITA_TEST_ADMIN_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { RateLimitUnavailable, createRateLimiter, pseudonym } from "../src/lib/auth/rate-limit.mjs";

const adminUrl = process.env.CIVITA_TEST_ADMIN_DATABASE_URL;
const local = adminUrl && ["127.0.0.1", "localhost"].includes(new URL(adminUrl).hostname);
const SECRET = randomBytes(32).toString("base64url");

test("RL-01 rate limiting against PostgreSQL", { skip: !local && "set CIVITA_TEST_ADMIN_DATABASE_URL to a local disposable database" }, async (t) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const role = `civita_rate_test_${randomBytes(4).toString("hex")}`;
  const password = randomBytes(18).toString("base64url");
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' IN ROLE civita_app`);
  const appUrl = new URL(adminUrl);
  appUrl.username = role;
  appUrl.password = password;
  const app = new pg.Pool({ connectionString: appUrl.href, max: 12 });
  const query = (text, values) => app.query(text, values);
  const limiter = createRateLimiter({ query, secret: SECRET });

  // Small test copies of two authentication policies, restored afterwards.
  const { rows: saved } = await admin.query("SELECT policy_name, max_requests, window_seconds FROM infrastructure.rate_limit_policies WHERE policy_name IN ('auth.sign_in.client', 'auth.sign_in.account', 'auth.sign_in.global')");
  await admin.query("UPDATE infrastructure.rate_limit_policies SET max_requests = 10, window_seconds = 3600 WHERE policy_name = 'auth.sign_in.client'");
  await admin.query("UPDATE infrastructure.rate_limit_policies SET max_requests = 3, window_seconds = 2 WHERE policy_name = 'auth.sign_in.account'");
  await admin.query("UPDATE infrastructure.rate_limit_policies SET max_requests = 100000 WHERE policy_name = 'auth.sign_in.global'");

  t.after(async () => {
    for (const row of saved) {
      await admin.query("UPDATE infrastructure.rate_limit_policies SET max_requests = $2, window_seconds = $3 WHERE policy_name = $1", [row.policy_name, row.max_requests, row.window_seconds]);
    }
    await app.end();
    await admin.query(`DROP ROLE ${role}`);
    await admin.end();
  });

  const client = (n) => `198.51.100.${n}`;

  await t.test("requests within the limit pass and the next one is refused", async () => {
    for (let i = 0; i < 10; i += 1) assert.equal((await limiter.check("sign_in", { client: client(1), account: `a${i}@example.test` })).allowed, true);
    const refused = await limiter.check("sign_in", { client: client(1), account: "a10@example.test" });
    assert.equal(refused.allowed, false);
    assert.ok(refused.retryAfter > 0 && refused.retryAfter <= 3600);
  });

  await t.test("one client targeting many accounts is limited by its client subject", async () => {
    const outcomes = [];
    for (let i = 0; i < 12; i += 1) outcomes.push((await limiter.check("sign_in", { client: client(2), account: `target${i}@example.test` })).allowed);
    assert.deepEqual(outcomes, [...Array(10).fill(true), false, false]);
  });

  await t.test("different clients failing on one account are limited by the account subject", async () => {
    const account = "victim@example.test";
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await limiter.check("sign_in", { client: client(10 + i), account })).allowed, true);
      await limiter.fail("sign_in", { client: client(10 + i), account });
    }
    assert.equal((await limiter.check("sign_in", { client: client(20), account })).allowed, false, "a fresh client is refused for the exhausted account");
    assert.equal((await limiter.check("sign_in", { client: client(21), account: "other@example.test" })).allowed, true, "other accounts are unaffected");
  });

  await t.test("limits recover when the window expires", async () => {
    const account = "expiry@example.test";
    for (let i = 0; i < 3; i += 1) await limiter.fail("sign_in", { client: client(30), account });
    assert.equal((await limiter.check("sign_in", { client: client(31), account })).allowed, false);
    await new Promise((resolve) => setTimeout(resolve, 2100));
    assert.equal((await limiter.check("sign_in", { client: client(32), account })).allowed, true);
  });

  await t.test("concurrent requests are counted atomically", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => limiter.check("sign_in", { client: client(40), account: `c${i}@example.test` })));
    assert.equal(results.filter((result) => result.allowed).length, 10, "exactly the limit is admitted");
    const { rows } = await admin.query("SELECT request_count FROM infrastructure.rate_limit_counters WHERE policy_name = 'auth.sign_in.client' AND subject_key = $1", [pseudonym(SECRET, "client", client(40))]);
    assert.equal(rows[0].request_count, 40, "every attempt is counted");
  });

  await t.test("only pseudonyms are stored", async () => {
    const { rows } = await admin.query("SELECT subject_key FROM infrastructure.rate_limit_counters");
    assert.ok(rows.length > 0);
    for (const { subject_key: key } of rows) {
      assert.doesNotMatch(key, /@|198\.51\.100|example/);
      assert.match(key, /^(global|(client|account|user):[A-Za-z0-9_-]{43})$/);
    }
  });

  await t.test("the website role cannot read or reset counters", async () => {
    await assert.rejects(app.query("SELECT * FROM infrastructure.rate_limit_counters"), { code: "42501" });
    await assert.rejects(app.query("DELETE FROM infrastructure.rate_limit_counters"), { code: "42501" });
    await assert.rejects(app.query("UPDATE infrastructure.rate_limit_policies SET max_requests = 1000000"), { code: "42501" });
  });

  await t.test("an unavailable database makes the limiter fail closed", async () => {
    const closed = new pg.Pool({ connectionString: "postgresql://nobody:x@127.0.0.1:1/postgres", connectionTimeoutMillis: 500 });
    const unavailable = createRateLimiter({ query: (text, values) => closed.query(text, values), secret: SECRET });
    await assert.rejects(unavailable.check("sign_in", { client: client(50), account: "a@example.test" }), RateLimitUnavailable);
    await closed.end();
  });
});
