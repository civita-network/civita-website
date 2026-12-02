// End-to-end verification of the minimal email-and-password architecture against
// local Supabase Auth, Mailpit, and a disposable database with the
// civita-infrastructure migrations. Not part of `npm test`. Never point it at a
// hosted project.
//
// Setup:
//   1. `supabase start` in civita-infrastructure (Auth with the CIVITA email
//      templates, Mailpit on port 54324, public sign-up disabled).
//   2. Create a login role in civita_app, for example
//      CREATE ROLE civita_website_e2e LOGIN PASSWORD '…' IN ROLE civita_app;
//   3. `npm run build`, then `next start -H 127.0.0.1 -p 3000` with
//      CIVITA_AUTH_ENABLED=1, CIVITA_AUTH_ALLOW_LOCAL=1, SITE_URL=http://127.0.0.1:3000,
//      the local Supabase URL and keys, the local database URL with
//      CIVITA_DATABASE_SSL=disable, a CIVITA_RATE_LIMIT_SECRET of at least 32
//      characters, CIVITA_TRUSTED_CLIENT_IP_HEADER=x-test-client-ip, and
//      CIVITA_SHARED_ACCOUNT_EMAILS=development@example.test. Leave
//      CIVITA_REGISTRATION unset (registration closed).
//   4. SUPABASE_SECRET_KEY=… node tests/e2e/auth-flow.mjs   (Playwright and Chromium)
//
// The Auth outage check stops and restarts the local Auth container
// (AUTH_CONTAINER, default supabase_auth_civita-infrastructure).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { createClient } = require("@supabase/supabase-js");
const pg = require("pg");

const BASE = "http://127.0.0.1:3000";
const MAIL = "http://127.0.0.1:54324";
const DATABASE = process.env.CIVITA_TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(DATABASE).hostname)) throw new Error("Local disposable database only");
const AUTH_CONTAINER = process.env.AUTH_CONTAINER ?? "supabase_auth_civita-infrastructure";
const db = new pg.Client({ connectionString: DATABASE });
await db.connect();
const log = (step) => console.log("✓", step);

const RESEARCHER = "researcher@example.test";
const SHARED = "development@example.test";
const PASSWORD = "first passphrase 2026";
const NEW_PASSWORD = "second passphrase 2026";
const SHARED_PASSWORD = "shared development passphrase 2026";

const admin = createClient("http://127.0.0.1:54321", process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const publicClient = createClient("http://127.0.0.1:54321", process.env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

async function clearMail() {
  await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });
}
async function latestLink(subjectHint, address) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
    const message = list.messages?.find((m) => m.To.some((to) => to.Address === address) && m.Subject.includes(subjectHint));
    if (message) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${message.ID}`)).json();
      return full.HTML.match(/href="([^"]+\/auth\/confirm[^"]+)"/)[1].replaceAll("&amp;", "&");
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email to ${address} for ${subjectHint}`);
}
async function mailCount(address) {
  const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
  return (list.messages ?? []).filter((m) => m.To.some((to) => to.Address === address)).length;
}
async function navText(page) {
  await page.waitForTimeout(800);
  return page.locator('nav[aria-label="Main navigation"]').first().innerText();
}
async function signIn(page, email, password, next = "/account") {
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
}
async function access(context, extraHeaders = {}) {
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  return fetch(BASE + "/api/contributions/access", { headers: { ...(cookie ? { cookie } : {}), ...extraHeaders } });
}

// Disposable state.
await db.query("DELETE FROM infrastructure.rate_limit_counters");
await db.query("DELETE FROM auth.users WHERE email LIKE '%@example.test'");
await clearMail();

const browser = await chromium.launch();
const newContext = (address) => browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": address } });
const visitor = await newContext("198.51.100.10");
const page = await visitor.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

// Public access -------------------------------------------------------------------
for (const path of ["/", "/explore", "/about", "/documentation"]) {
  const response = await page.goto(BASE + path);
  assert.equal(response.status(), 200, path);
}
assert.equal((await visitor.cookies()).length, 0);
assert.match(await navText(page), /Sign in/);
assert.equal((await access(visitor)).status, 401);
log("visitors browse public resources without cookies; contribution access requires a session");

// Public registration disabled ----------------------------------------------------
const direct = await publicClient.auth.signUp({ email: "direct@example.test", password: PASSWORD });
assert.equal(direct.error?.code, "signup_disabled");
await page.goto(BASE + "/register");
await page.getByText("Registration is not available. CIVITA accounts are provisioned by the maintainer.").waitFor();
const registerBody = new FormData();
registerBody.set("email", "selfservice@example.test");
registerBody.set("password", PASSWORD);
registerBody.set("passwordConfirmation", PASSWORD);
const registered = await (await fetch(BASE + "/api/account/register", { method: "POST", body: registerBody, headers: { origin: BASE } })).json();
assert.equal(registered.ok, false);
assert.equal((await db.query("SELECT count(*)::int AS n FROM auth.users WHERE email IN ('direct@example.test', 'selfservice@example.test')")).rows[0].n, 0);
log("public registration is disabled at the provider and on the website");

// Manual provisioning (the maintainer's dashboard action, here through the local admin API)
const researcher = (await admin.auth.admin.createUser({ email: RESEARCHER, password: PASSWORD, email_confirm: true })).data.user;
const shared = (await admin.auth.admin.createUser({ email: SHARED, password: SHARED_PASSWORD, email_confirm: true })).data.user;
assert.ok(researcher?.id && shared?.id);
const { rows: civitaTables } = await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'infrastructure' ORDER BY 1");
assert.deepEqual(civitaTables.map((row) => row.tablename), ["rate_limit_counters", "rate_limit_policies"]);
log("manually provisioned accounts exist only in Supabase Auth; CIVITA stores no account records");

// Login, persistent session, contribution access -------------------------------------
await signIn(page, RESEARCHER, "wrong password value");
await page.getByText("The email or password is incorrect").waitFor();
await signIn(page, RESEARCHER, PASSWORD);
await page.waitForURL(BASE + "/account");
await page.getByText(`Signed in as ${RESEARCHER}`).waitFor();
assert.match(await navText(page), /Account/);
const sessionCookies = (await visitor.cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
assert.ok(sessionCookies.length && sessionCookies.every((cookie) => cookie.httpOnly && cookie.sameSite === "Lax"));
assert.ok(sessionCookies.every((cookie) => cookie.expires > Date.now() / 1000 + 86400), "persistent cookies survive a browser restart");
for (const label of ["First name", "Institution", "Country", "ORCID"]) assert.equal(await page.getByText(label).count(), 0, label);
log("sign-in works with email and password, sets persistent HttpOnly cookies, and shows no profile fields");

const restarted = await browser.newContext({ storageState: await visitor.storageState(), extraHTTPHeaders: { "x-test-client-ip": "198.51.100.10" } });
const restartedPage = await restarted.newPage();
await restartedPage.goto(BASE + "/account");
await restartedPage.getByText(`Signed in as ${RESEARCHER}`).waitFor();
log("the session persists across a browser restart");

const allowed = await access(visitor);
assert.equal(allowed.status, 200);
assert.deepEqual(await allowed.json(), { authorized: true, scope: ["candidate_contributions"] });
assert.equal((await access(visitor, { "x-user-id": shared.id, authorization: `Bearer ${shared.id}` })).status, 200, "client identity headers are ignored");
assert.equal((await fetch(BASE + "/api/contributions/access", { headers: { cookie: "sb-127-auth-token=forged" } })).status, 401);
log("a verified session may use contribution workflows; forged cookies and client-supplied identities are rejected");

// Password recovery and change, global revocation ------------------------------------
await clearMail();
const recovery = await newContext("198.51.100.11");
const recoveryPage = await recovery.newPage();
await recoveryPage.goto(BASE + "/forgot-password");
await recoveryPage.fill("#email", RESEARCHER);
await recoveryPage.click('button[type="submit"]');
await recoveryPage.getByText("If an account exists for that address").waitFor();
await recoveryPage.goto(await latestLink("Reset your CIVITA password", RESEARCHER));
await recoveryPage.waitForURL(BASE + "/account/password");
assert.equal(await recoveryPage.locator("#currentPassword").count(), 0);
await recoveryPage.fill("#password", NEW_PASSWORD);
await recoveryPage.fill("#passwordConfirmation", NEW_PASSWORD);
await recoveryPage.click('button[type="submit"]');
await recoveryPage.getByText("Your password has been changed.").waitFor();
await restartedPage.goto(BASE + "/account");
await restartedPage.waitForURL(/\/login\?next=%2Faccount/);
log("password recovery changes the password and signs out the account's other sessions");

await signIn(page, RESEARCHER, NEW_PASSWORD);
await page.waitForURL(BASE + "/account");
await page.click('button:has-text("Sign out on all devices")');
await page.waitForURL(BASE + "/");
await recoveryPage.goto(BASE + "/account");
await recoveryPage.waitForURL(/\/login/);
assert.equal((await access(recovery)).status, 401);
log("signing out on all devices revokes every session");

// Shared development account ---------------------------------------------------------
const collaboratorA = await newContext("198.51.100.20");
const collaboratorB = await newContext("198.51.100.21");
const pageA = await collaboratorA.newPage();
const pageB = await collaboratorB.newPage();
await signIn(pageA, SHARED, SHARED_PASSWORD);
await pageA.waitForURL(BASE + "/account");
await signIn(pageB, SHARED, SHARED_PASSWORD);
await pageB.waitForURL(BASE + "/account");
await pageA.getByText("This is a shared CIVITA development account").waitFor();
assert.equal(await pageA.getByText("Change password").count(), 0);
assert.equal(await pageA.getByText("Delete account").count(), 0);
assert.equal(await pageA.getByText("Sign out on all devices").count(), 0);
for (const path of ["/account/password", "/account/delete"]) {
  await pageA.goto(BASE + path);
  await pageA.waitForURL(BASE + "/account");
}
assert.equal((await access(collaboratorA)).status, 200);
assert.equal((await access(collaboratorB)).status, 200);
await clearMail();
const resetShared = new FormData();
resetShared.set("email", SHARED);
assert.equal((await (await fetch(BASE + "/api/account/password-reset", { method: "POST", body: resetShared, headers: { origin: BASE } })).json()).ok, true);
await new Promise((resolve) => setTimeout(resolve, 1000));
assert.equal(await mailCount(SHARED), 0, "no reset email for the shared account");
log("collaborators share the development account concurrently; it can contribute but cannot change credentials, delete itself, or reset by email");

await pageA.click('button:has-text("Sign out")');
await pageA.waitForURL(BASE + "/");
assert.equal((await access(collaboratorB)).status, 200, "one collaborator's sign-out does not end the others");

// Maintainer rotation: new password in the dashboard, then revoke all sessions.
await admin.auth.admin.updateUserById(shared.id, { password: "rotated shared passphrase 2027" });
await db.query("DELETE FROM auth.sessions WHERE user_id = $1", [shared.id]);
await pageB.goto(BASE + "/account");
await pageB.waitForURL(/\/login/);
assert.equal((await access(collaboratorB)).status, 401);
await signIn(pageB, SHARED, SHARED_PASSWORD);
await pageB.getByText("The email or password is incorrect").waitFor();
await signIn(pageB, SHARED, "rotated shared passphrase 2027");
await pageB.waitForURL(BASE + "/account");
log("password rotation and session revocation by the maintainer end every collaborator session");

// Rate limiting ---------------------------------------------------------------------
const statuses = [];
for (let i = 0; i < 11; i += 1) {
  const body = new FormData();
  body.set("email", "rate-limit-target@example.test");
  body.set("password", "wrong password value");
  statuses.push((await fetch(BASE + "/api/account/sign-in", { method: "POST", body, headers: { origin: BASE, "x-test-client-ip": `203.0.113.${i + 1}`, "x-forwarded-for": "10.0.0.1" } })).status);
}
assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
assert.equal((await fetch(BASE + "/api/account/sign-in", { method: "POST", body: new FormData(), headers: { origin: "https://evil.example" } })).status, 403);
log("PostgreSQL rate limiting returns HTTP 429; forged forwarding headers and cross-site requests are refused");

// Account deletion --------------------------------------------------------------------
await signIn(page, RESEARCHER, NEW_PASSWORD);
await page.waitForURL(BASE + "/account");
await page.goto(BASE + "/account/delete");
await page.fill("#password", "wrong password value");
await page.fill("#confirmation", "DELETE");
await page.click('button:has-text("Delete my account")');
await page.getByText("Enter your current password.").first().waitFor();
await page.fill("#password", NEW_PASSWORD);
await page.click('button:has-text("Delete my account")');
await page.waitForURL(BASE + "/account/deleted");
assert.equal((await db.query("SELECT count(*)::int AS n FROM auth.users WHERE id = $1", [researcher.id])).rows[0].n, 0);
assert.equal((await db.query("SELECT count(*)::int AS n FROM auth.sessions WHERE user_id = $1", [researcher.id])).rows[0].n, 0);
assert.equal((await access(visitor)).status, 401);
await signIn(page, RESEARCHER, NEW_PASSWORD);
await page.getByText("The email or password is incorrect").waitFor();
log("deletion removes the Auth user and its sessions; the account can no longer sign in");

// Unavailable Auth service -------------------------------------------------------------
execFileSync("docker", ["stop", AUTH_CONTAINER], { stdio: "ignore" });
try {
  const unavailable = await access(collaboratorB);
  assert.equal(unavailable.status, 503);
  const body = new FormData();
  body.set("password", "a brand new passphrase");
  body.set("passwordConfirmation", "a brand new passphrase");
  const cookie = (await collaboratorB.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  assert.equal((await fetch(BASE + "/api/account/password-change", { method: "POST", body, headers: { origin: BASE, cookie } })).status, 503);
} finally {
  execFileSync("docker", ["start", AUTH_CONTAINER], { stdio: "ignore" });
}
for (let i = 0; i < 60 && (await access(collaboratorB)).status === 503; i += 1) await new Promise((resolve) => setTimeout(resolve, 1000));
assert.equal((await access(collaboratorB)).status, 200);
log("an unavailable Auth service fails closed with HTTP 503 and recovers");

// Hostile redirects ------------------------------------------------------------------------
await page.goto(BASE + "/auth/confirm?token_hash=x&type=signup&next=//evil.example");
assert.equal(new URL(page.url()).origin, BASE);
log("hostile next parameters stay on the site");

assert.deepEqual(errors, [], "no browser page errors");
await admin.auth.admin.deleteUser(shared.id);
await browser.close();
await db.end();
console.log("All end-to-end checks passed.");
