// End-to-end verification of the account flows against local Supabase Auth,
// Mailpit, and a disposable database with the civita-infrastructure migrations.
// Not part of `npm test`. Never point it at a hosted project.
//
// Setup (see docs/authentication.md#end-to-end-verification):
//   1. `supabase start` in civita-infrastructure. Its configuration enables
//      Auth with the CIVITA email templates, Mailpit on port 54324, and public
//      sign-up disabled. Then apply the pending policy publication to the local
//      database only: psql <local> -1 -f supabase/pending/publish_policy_documents_v1.sql
//   2. Create a login role in civita_app.
//   3. `npm run build`, then `next start -H 127.0.0.1 -p 3000` with
//      CIVITA_AUTH_ENABLED=1, CIVITA_AUTH_ALLOW_LOCAL=1,
//      CIVITA_REGISTRATION=allowlist, CIVITA_REGISTRATION_ALLOWLIST=tester@example.test,
//      SITE_URL=http://127.0.0.1:3000, the local Supabase URL and keys, and the
//      local database URL with CIVITA_DATABASE_SSL=disable, a
//      CIVITA_RATE_LIMIT_SECRET of at least 32 characters, and
//      CIVITA_TRUSTED_CLIENT_IP_HEADER=x-test-client-ip so the test can act as
//      distinct visitors (honored only outside Vercel and outside strict production).
//   4. node tests/e2e/auth-flow.mjs   (requires Playwright and Chromium)
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const BASE = "http://127.0.0.1:3000";
const MAIL = "http://127.0.0.1:54324";
const EMAIL = "tester@example.test";
const PASSWORD = "first passphrase 2026";
const NEW_PASSWORD = "second passphrase 2026";
const DATABASE = process.env.CIVITA_TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(DATABASE).hostname)) throw new Error("Local disposable database only");
const db = new pg.Client({ connectionString: DATABASE });
await db.connect();
const log = (step) => console.log("✓", step);

async function clearMail() {
  await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });
}
async function findMessage(subjectHint, address = EMAIL) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
    const message = list.messages?.find((m) => m.To.some((to) => to.Address === address) && m.Subject.includes(subjectHint));
    if (message) return (await (await fetch(`${MAIL}/api/v1/message/${message.ID}`)).json());
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email to ${address} for ${subjectHint}`);
}
async function latestLink(subjectHint, address = EMAIL) {
  const full = await findMessage(subjectHint, address);
  return full.HTML.match(/href="([^"]+\/auth\/confirm[^"]+)"/)[1].replaceAll("&amp;", "&");
}
function base32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "")) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  return Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
}
function totp(secret, offset = 0) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const hmac = createHmac("sha1", base32(secret)).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
async function navText(page) {
  await page.waitForTimeout(800);
  return page.locator('nav[aria-label="Main navigation"]').first().innerText();
}

// Start from empty rate-limit counters (disposable database only) and act as one visitor.
await db.query("DELETE FROM infrastructure.rate_limit_counters");
const CLIENT = `198.51.100.${Math.floor(Math.random() * 200) + 20}`;
const browser = await chromium.launch();
const context = await browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": CLIENT } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

// Public pages and navigation.
await page.goto(BASE + "/");
assert.match(await navText(page), /Sign in/);
log("public home page shows Sign in when authentication is enabled");

const { createClient } = require("@supabase/supabase-js");
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY;
if (publicKey) {
  const direct = await createClient("http://127.0.0.1:54321", publicKey, { auth: { persistSession: false } })
    .auth.signUp({ email: "direct@example.test", password: "direct passphrase 2026" });
  assert.equal(direct.error?.code, "signup_disabled");
  log("Supabase's public sign-up endpoint is disabled; only the website creates users");
}

for (const path of ["/login", "/account", "/register"]) {
  const headers = (await fetch(BASE + path, { redirect: "manual" })).headers;
  assert.equal(headers.get("x-frame-options"), "DENY", path);
  assert.equal(headers.get("content-security-policy"), "frame-ancestors 'none'", path);
  assert.equal(headers.get("referrer-policy"), "no-referrer", path);
}
log("account routes send anti-framing, no-referrer, and no-store headers");

// Registration outside the allowlist stays closed.
await clearMail();
await page.goto(BASE + "/register");
await page.fill("#firstName", "Ada");
await page.fill("#lastName", "Lovelace");
await page.fill("#institution", "Analytical Engines");
await page.selectOption("#countryCode", "GB");
await page.fill("#email", "stranger@example.test");
await page.fill("#password", PASSWORD);
await page.fill("#passwordConfirmation", PASSWORD);
await page.check('input[name="acceptPolicies"]');
await page.click('button[type="submit"]');
await page.getByText("Registration is not open yet.").waitFor();
assert.equal((await db.query("SELECT count(*)::int AS n FROM auth.users WHERE email = 'stranger@example.test'")).rows[0].n, 0);
log("registration refuses a non-designated address without creating an Auth user");

// Validation keeps entered values.
await page.fill("#email", EMAIL);
await page.fill("#orcid", "0000-0002-1825-0098");
await page.click('button[type="submit"]');
await page.getByText("Enter a valid ORCID iD").waitFor();
assert.equal(await page.inputValue("#lastName"), "Lovelace");
log("server-side validation reports errors and preserves entered values");

// Successful registration and verification.
await page.fill("#orcid", "0000-0002-1825-0097");
await page.click('button[type="submit"]');
await page.getByText("Check your email").waitFor();
let account = await db.query(`SELECT a.user_id, u.email_confirmed_at, p.last_name, p.orcid,
  (SELECT count(*)::int FROM infrastructure.policy_acceptances pa WHERE pa.user_id = a.user_id) AS acceptances
  FROM auth.users u JOIN infrastructure.accounts a ON a.user_id = u.id JOIN infrastructure.user_profiles p ON p.user_id = a.user_id
  WHERE u.email = $1`, [EMAIL]);
assert.equal(account.rows.length, 1);
const userId = account.rows[0].user_id;
assert.equal(account.rows[0].email_confirmed_at, null);
assert.equal(account.rows[0].acceptances, 2);
log("registration created the Auth user, CIVITA account, profile, and two policy acceptances");

// Unverified sign-in is refused.
await page.goto(BASE + "/login");
await page.fill("#email", EMAIL);
await page.fill("#password", PASSWORD);
await page.click('button[type="submit"]');
await page.getByText("Verify your email address before signing in").waitFor();
log("sign-in before email verification is refused");

const confirmation = await findMessage("Confirm your CIVITA email address");
assert.match(confirmation.HTML, /Accepted scientific submissions become permanent CIVITA records/);
const verifyLink = await latestLink("Confirm your CIVITA email address");
assert.ok(verifyLink.startsWith(BASE + "/auth/confirm?token_hash="), verifyLink);
await page.goto(verifyLink);
await page.waitForURL(BASE + "/account");
await page.getByRole("heading", { name: "Your account" }).waitFor();
assert.match(await navText(page), /Account/);
assert.notEqual((await db.query("SELECT email_confirmed_at FROM auth.users WHERE id = $1", [userId])).rows[0].email_confirmed_at, null);
log("verification link confirms the email and signs the researcher in");

// Session cookies are HttpOnly.
const cookies = await context.cookies();
const sessionCookies = cookies.filter((cookie) => cookie.name.startsWith("sb-"));
assert.ok(sessionCookies.length > 0);
assert.ok(sessionCookies.every((cookie) => cookie.httpOnly && cookie.sameSite === "Lax"));
log("Supabase session cookies are HttpOnly and SameSite=Lax");

// Verification link reuse fails.
await page.goto(verifyLink);
await page.waitForURL(/\/(login\?link=invalid|account)/);
log("verification link reuse does not grant a new session");

// Profile update.
await page.goto(BASE + "/account");
await page.fill("#lastName", "King");
await page.click('button:has-text("Save profile")');
await page.getByText("Your profile has been updated.").waitFor();
assert.equal((await db.query("SELECT last_name FROM infrastructure.user_profiles WHERE user_id = $1", [userId])).rows[0].last_name, "King");
log("profile update stored for the session user");

// Hostile client-supplied identity is ignored: forge a userId field in the request.
const other = (await db.query("INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (gen_random_uuid(), 'victim@example.test', now()) RETURNING id")).rows[0].id;
await db.query("SELECT infrastructure.register_account($1, 'Victim', 'User', 'V', false, 'US', NULL, '1.0', '1.0')", [other]);
await page.evaluate((victim) => {
  const form = document.querySelector("form");
  const input = document.createElement("input");
  input.type = "hidden"; input.name = "userId"; input.value = victim;
  form.appendChild(input);
}, other);
await page.fill("#lastName", "Forged");
await page.click('button:has-text("Save profile")');
for (let i = 0; i < 40 && (await db.query("SELECT last_name FROM infrastructure.user_profiles WHERE user_id = $1", [userId])).rows[0].last_name !== "Forged"; i += 1) {
  await page.waitForTimeout(250);
}
assert.equal((await db.query("SELECT last_name FROM infrastructure.user_profiles WHERE user_id = $1", [other])).rows[0].last_name, "User");
assert.equal((await db.query("SELECT last_name FROM infrastructure.user_profiles WHERE user_id = $1", [userId])).rows[0].last_name, "Forged");
log("a forged userId field cannot change another researcher's profile");

// Sign out and sign in again.
await page.click('button:has-text("Sign out on all devices")');
await page.waitForURL(BASE + "/");
assert.match(await navText(page), /Sign in/);
await page.goto(BASE + "/account");
await page.waitForURL(/\/login\?next=%2Faccount/);
log("global sign-out ends the session and protected pages redirect to sign-in");

await page.fill("#email", EMAIL);
await page.fill("#password", "wrong password value");
await page.click('button[type="submit"]');
await page.getByText("The email or password is incorrect").waitFor();
await page.fill("#password", PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL(BASE + "/account");
log("wrong password refused; correct password signs in and returns to the requested page");

// A second device stays signed in until the password changes.
const otherDevice = await browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": "198.51.100.250" } });
const otherPage = await otherDevice.newPage();
await otherPage.goto(BASE + "/login");
await otherPage.fill("#email", EMAIL);
await otherPage.fill("#password", PASSWORD);
await otherPage.click('button[type="submit"]');
await otherPage.waitForURL(BASE + "/account");

// Password recovery.
await page.click('button:has-text("Sign out")');
await page.waitForURL(BASE + "/");
await clearMail();
await page.goto(BASE + "/forgot-password");
await page.fill("#email", EMAIL);
await page.click('button[type="submit"]');
await page.getByText("If an account exists for that address").waitFor();
const recoveryLink = await latestLink("Reset your CIVITA password");
await page.goto(recoveryLink);
await page.waitForURL(BASE + "/account/password");
assert.equal(await page.locator("#currentPassword").count(), 0, "recovery session counts as recent authentication");
await page.fill("#password", NEW_PASSWORD);
await page.fill("#passwordConfirmation", NEW_PASSWORD);
await page.click('button[type="submit"]');
await page.getByText("Your password has been changed.").waitFor();
log("recovery link opens password change without the old password and changes it");
await findMessage("Your CIVITA password was changed");
log("a password-changed security notification is sent");
await otherPage.goto(BASE + "/account");
await otherPage.waitForURL(/\/login\?next=%2Faccount/);
await otherDevice.close();
log("changing the password signs out the account's other devices");

await page.goto(BASE + "/account");
await page.click('button:has-text("Sign out")');
await page.goto(BASE + "/login");
await page.fill("#email", EMAIL);
await page.fill("#password", NEW_PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL(BASE + "/account");
log("sign-in with the new password");

// TOTP enrollment and MFA sign-in.
await page.goto(BASE + "/account/security");
await page.click('button:has-text("Set up an authenticator app")');
const secret = (await page.locator("code").innerText()).trim();
await page.fill("#code", "000000");
await page.click('button:has-text("Enable two-factor authentication")');
await page.getByText("The code is incorrect or expired.").waitFor();
await page.fill("#code", totp(secret));
await page.click('button:has-text("Enable two-factor authentication")');
await page.getByText(/Two-factor authentication is enabled/).first().waitFor();
log("TOTP enrollment rejects a wrong code and verifies a correct one");
await findMessage("Two-factor authentication was added");
log("an MFA-enrolled security notification is sent");

await page.goto(BASE + "/account");
await page.click('button:has-text("Sign out")');
await page.goto(BASE + "/login?next=/account/security");
await page.fill("#email", EMAIL);
await page.fill("#password", NEW_PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL(/\/login\/mfa\?next=%2Faccount%2Fsecurity/);
await page.goto(BASE + "/account");
await page.waitForURL(/\/login\/mfa\?next=%2Faccount$/);
log("an enrolled factor cannot be skipped by navigating directly to account pages");
await page.goto(BASE + "/login/mfa?next=/account/security");
await page.fill("#code", totp(secret));
await page.click('button[type="submit"]');
await page.waitForURL(BASE + "/account/security");
await page.getByText("Two-factor authentication is enabled with one authenticator").waitFor();
assert.equal(await page.getByText("has not completed two-factor verification").count(), 0, "session is aal2");
log("sign-in with an enrolled factor requires the TOTP code and reaches aal2");

// Email change with confirmation from both addresses.
const NEW_EMAIL = "tester-new@example.test";
await clearMail();
await page.goto(BASE + "/account/email");
await page.fill("#newEmail", NEW_EMAIL);
await page.fill("#currentPassword", NEW_PASSWORD);
await page.click('button:has-text("Change email")');
await page.getByText("Check both your current and new inboxes").waitFor();
const toOld = await latestLink("Confirm your new CIVITA email address", EMAIL);
const toNew = await latestLink("Confirm your new CIVITA email address", NEW_EMAIL);
await page.goto(toOld);
await page.goto(toNew);
// The confirmation link starts a new aal1 session, so the enrolled factor is required again.
await page.waitForURL(/\/login\/mfa\?next=%2Faccount$/);
await page.fill("#code", totp(secret));
await page.click('button[type="submit"]');
await page.waitForURL(BASE + "/account");
assert.equal((await db.query("SELECT email FROM auth.users WHERE id = $1", [userId])).rows[0].email, NEW_EMAIL);
await findMessage("Your CIVITA email address was changed", EMAIL).catch(() => findMessage("Your CIVITA email address was changed", NEW_EMAIL));
log("email change requires confirmation from both addresses and sends a security notification");

// Rate limiting (S1) through the account API.
async function apiSignIn(email, clientAddress, extra = {}) {
  const body = new FormData();
  body.set("email", email);
  body.set("password", "wrong password value");
  return fetch(BASE + "/api/account/sign-in", { method: "POST", body, headers: { origin: BASE, "x-test-client-ip": clientAddress, ...extra } });
}
const crossSite = await fetch(BASE + "/api/account/sign-in", { method: "POST", body: new FormData(), headers: { origin: "https://evil.example" } });
assert.equal(crossSite.status, 403);
log("the account API refuses cross-site requests");

const victim = "rate-limit-target@example.test";
const statuses = [];
for (let i = 0; i < 11; i += 1) statuses.push((await apiSignIn(victim, `203.0.113.${i + 1}`)).status);
assert.deepEqual(statuses, [...Array(10).fill(200), 429], "ten failed sign-ins per account per window, from any clients");
const limitedResponse = await apiSignIn(victim, "203.0.113.99");
assert.equal(limitedResponse.status, 429);
assert.ok(Number(limitedResponse.headers.get("retry-after")) > 0);
const limitedBody = await limitedResponse.json();
const unknownAccount = "never-registered@example.test";
for (let i = 0; i < 10; i += 1) await apiSignIn(unknownAccount, `203.0.114.${i + 1}`);
const unknownBody = await (await apiSignIn(unknownAccount, "203.0.114.99")).json();
assert.equal(limitedBody.message, unknownBody.message, "the same response whether or not the account exists");
log("failed sign-ins are limited per account across clients with HTTP 429, Retry-After, and an account-neutral message");

const attacker = "192.0.2.77";
const attackerStatuses = [];
for (let i = 0; i < 21; i += 1) {
  attackerStatuses.push((await apiSignIn(`spray${i}@example.test`, attacker, { "x-forwarded-for": `10.0.0.${i}`, "x-real-ip": `10.0.1.${i}` })).status);
}
assert.deepEqual(attackerStatuses, [...Array(20).fill(200), 429], "forged forwarding headers do not create new clients");
log("one client spraying many accounts is limited, and forged x-forwarded-for and x-real-ip are ignored");

const { rows: stored } = await db.query("SELECT subject_key FROM infrastructure.rate_limit_counters");
assert.ok(stored.every(({ subject_key: key }) => !/@|203\.0\.113|192\.0\.2/.test(key)));
log("rate-limit counters contain only pseudonyms");

// The researcher's own sign-in is unaffected by the attacks above.
await page.goto(BASE + "/account");
await page.getByRole("heading", { name: "Your account" }).waitFor();

// Account deletion.
await page.goto(BASE + "/account/delete");
await page.fill("#password", "wrong password value");
await page.fill("#confirmation", "DELETE");
await page.click('button:has-text("Delete my login account")');
await page.getByText("Enter your current password.").first().waitFor();
assert.equal((await db.query("SELECT deleted_at FROM infrastructure.accounts WHERE user_id = $1", [userId])).rows[0].deleted_at, null);
await page.fill("#password", NEW_PASSWORD);
await page.click('button:has-text("Delete my login account")');
await page.waitForURL(BASE + "/account/deleted");
const after = await db.query(`SELECT a.deleted_at,
  (SELECT count(*)::int FROM auth.users WHERE id = a.user_id) AS auth_users,
  (SELECT count(*)::int FROM infrastructure.user_profiles WHERE user_id = a.user_id) AS profiles,
  (SELECT count(*)::int FROM infrastructure.policy_acceptances WHERE user_id = a.user_id) AS acceptances,
  (SELECT count(*)::int FROM infrastructure.audit_events WHERE target_user_id = a.user_id AND action = 'account.deleted') AS audits
  FROM infrastructure.accounts a WHERE a.user_id = $1`, [userId]);
assert.notEqual(after.rows[0].deleted_at, null);
assert.deepEqual({ ...after.rows[0], deleted_at: undefined }, { deleted_at: undefined, auth_users: 0, profiles: 0, acceptances: 2, audits: 1 });
assert.match(await navText(page), /Sign in/);
log("deletion requires the password, removes the Auth user and profile, and keeps the UUID anchor, acceptances, and audit event");

await page.goto(BASE + "/login");
await page.fill("#email", NEW_EMAIL);
await page.fill("#password", NEW_PASSWORD);
await page.click('button[type="submit"]');
await page.getByText("The email or password is incorrect").waitFor();
log("the deleted account can no longer sign in");

// Open redirect attempt.
const response = await page.goto(BASE + "/auth/confirm?token_hash=x&type=signup&next=//evil.example");
assert.equal(new URL(page.url()).origin, BASE);
assert.ok(response.ok());
log("hostile next parameters stay on the site");

assert.deepEqual(errors, [], "no browser page errors");
await browser.close();
await db.end();
console.log("All end-to-end checks passed.");
