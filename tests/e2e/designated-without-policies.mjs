// Stage 1 of controlled testing: designated accounts before any policy version is
// published. Run against a local stack whose database has the technical
// migrations only (no supabase/pending/ policy publication), with the website
// started as for tests/e2e/auth-flow.mjs. Never point it at a hosted project.
//
// Verifies that, without published policies, registration and profile creation
// stay closed (no bypass) while Auth-level flows can be tested: maintainer-created
// sign-in, session and headers, recovery email, password change, sign-out, and
// rate limiting.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { createClient } = require("@supabase/supabase-js");
const pg = require("pg");

const BASE = "http://127.0.0.1:3000";
const MAIL = "http://127.0.0.1:54324";
const DATABASE = process.env.CIVITA_TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(DATABASE).hostname)) throw new Error("Local disposable database only");
const db = new pg.Client({ connectionString: DATABASE });
await db.connect();
const log = (step) => console.log("✓", step);
const EMAIL = "designated@example.test";
const PASSWORD = "designated passphrase 2026";

assert.equal((await db.query("SELECT count(*)::int AS n FROM infrastructure.policy_documents")).rows[0].n, 0, "no published policies");
await db.query("DELETE FROM infrastructure.rate_limit_counters");
await db.query("DELETE FROM auth.users WHERE email = $1", [EMAIL]);
await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });

// The maintainer creates the designated Auth user (here through the local admin API).
const admin = createClient("http://127.0.0.1:54321", process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: created, error } = await admin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true });
assert.equal(error, null);
log("a maintainer-created designated Auth user exists without a CIVITA account");

const browser = await chromium.launch();
const context = await browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": "198.51.100.200" } });
const page = await context.newPage();

await page.goto(BASE + "/register");
await page.getByText("Registration is not open yet.").waitFor();
const apiRegister = new FormData();
for (const [key, value] of Object.entries({ firstName: "D", lastName: "T", institution: "X", countryCode: "US", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD, acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" })) apiRegister.set(key, value);
const registered = await (await fetch(BASE + "/api/account/register", { method: "POST", body: apiRegister, headers: { origin: BASE } })).json();
assert.equal(registered.message, "Registration is not open yet.");
log("registration stays closed without published policies, through the page and the API");

await page.goto(BASE + "/login");
await page.fill("#email", EMAIL);
await page.fill("#password", PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL(BASE + "/account/complete");
await page.getByText("Registration is not open for this account yet.").waitFor();
for (const path of ["/account", "/account/security", "/account/delete"]) {
  await page.goto(BASE + path);
  await page.waitForURL(BASE + "/account/complete");
}
const complete = new FormData();
for (const [key, value] of Object.entries({ firstName: "D", lastName: "T", institution: "X", countryCode: "US", acceptPolicies: "on", termsVersion: "1.0", privacyVersion: "1.0" })) complete.set(key, value);
const cookieHeader = (await context.cookies()).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
const completion = await (await fetch(BASE + "/api/account/complete-registration", { method: "POST", body: complete, headers: { origin: BASE, cookie: cookieHeader } })).json();
assert.equal(completion.ok, false);
assert.equal((await db.query("SELECT count(*)::int AS n FROM infrastructure.accounts WHERE user_id = $1", [created.user.id])).rows[0].n, 0);
log("sign-in works, account pages require a profile, and profile completion is refused without policies");

const cookies = (await context.cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
assert.ok(cookies.length && cookies.every((cookie) => cookie.httpOnly));
assert.equal((await fetch(BASE + "/login")).headers.get("x-frame-options"), "DENY");
log("session cookies are HttpOnly and account routes send security headers");

await page.goto(BASE + "/account/password");
await page.fill("#password", "designated passphrase 2027");
await page.fill("#passwordConfirmation", "designated passphrase 2027");
await page.click('button[type="submit"]');
await page.getByText("Your password has been changed.").waitFor();
log("a recently signed-in designated user can change the password");

await page.goto(BASE + "/account/complete");
await context.clearCookies();
await page.goto(BASE + "/forgot-password");
await page.fill("#email", EMAIL);
await page.click('button[type="submit"]');
await page.getByText("If an account exists for that address").waitFor();
let link = null;
for (let i = 0; i < 40 && !link; i += 1) {
  const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
  const message = list.messages?.find((m) => m.Subject.includes("Reset your CIVITA password"));
  if (message) link = (await (await fetch(`${MAIL}/api/v1/message/${message.ID}`)).json()).HTML.match(/href="([^"]+\/auth\/confirm[^"]+)"/)[1].replaceAll("&amp;", "&");
  else await new Promise((resolve) => setTimeout(resolve, 250));
}
await page.goto(link);
await page.waitForURL(BASE + "/account/password");
log("the CIVITA recovery email arrives and its link opens password change");

const statuses = [];
for (let i = 0; i < 11; i += 1) {
  const body = new FormData();
  body.set("email", EMAIL);
  body.set("password", "wrong password value");
  statuses.push((await fetch(BASE + "/api/account/sign-in", { method: "POST", body, headers: { origin: BASE, "x-test-client-ip": `203.0.113.${i + 1}` } })).status);
}
assert.equal(statuses.at(-1), 429);
log("rate limiting applies to designated accounts");

await browser.close();
await admin.auth.admin.deleteUser(created.user.id);
assert.equal((await db.query("SELECT count(*)::int AS n FROM infrastructure.accounts WHERE user_id = $1", [created.user.id])).rows[0].n, 0);
log("removing the designated Auth user leaves no CIVITA account or provenance to reconcile");
await db.end();
console.log("All Stage 1 checks passed.");
