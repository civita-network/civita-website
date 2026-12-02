// End-to-end check of the geometry contribution pathway against local Supabase
// Auth. Not part of `npm test`; never point it at a hosted project.
//
// Start the website as for tests/e2e/auth-flow.mjs, adding syntactically valid
// placeholder storage settings so submission reports as available:
//   GEOMETRY_SUBMISSIONS_ENABLED=1 GEOMETRY_GITHUB_TOKEN=placeholder
//   GEOMETRY_RATE_LIMIT_URL=https://placeholder.upstash.io/ GEOMETRY_RATE_LIMIT_TOKEN=placeholder
//   GEOMETRY_RATE_LIMIT_SECRET=<32+ characters>
// The placeholders cannot reach GitHub or Upstash. A request that passes
// authentication therefore stops at the submission rate limiter with HTTP 503,
// which shows that authentication ran first. Storage itself is covered by the unit
// tests with a mocked private repository. In the browser, the final POST is
// stubbed to exercise the confirmation display.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { createClient } = require("@supabase/supabase-js");
const pg = require("pg");

const BASE = "http://127.0.0.1:3000";
const PRODUCTION_ORIGIN = "https://civita.network"; // the geometry route's fixed origin check
const DATABASE = process.env.CIVITA_TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(DATABASE).hostname)) throw new Error("Local disposable database only");
const fixtures = new URL("../fixtures/geometry/", import.meta.url);
const db = new pg.Client({ connectionString: DATABASE });
await db.connect();
const log = (step) => console.log("✓", step);
const SHARED = "development@example.test";
const PASSWORD = "shared development passphrase 2026";

await db.query("DELETE FROM infrastructure.rate_limit_counters");
await db.query("DELETE FROM auth.users WHERE email LIKE '%@example.test'");
const admin = createClient("http://127.0.0.1:54321", process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const shared = (await admin.auth.admin.createUser({ email: SHARED, password: PASSWORD, email_confirm: true })).data.user;

const browser = await chromium.launch();
const context = await browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": "198.51.100.40" } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

async function serverSubmit(cookie) {
  const form = new FormData();
  form.set("name", "prism");
  form.set("acknowledgment", "accepted");
  form.set("geometry", new Blob([readFileSync(new URL("prism.json", fixtures))]), "prism.json");
  form.set("figure", new Blob([readFileSync(new URL("prism.tex", fixtures))]), "prism.tex");
  return fetch(BASE + "/api/geometry-submissions", { method: "POST", body: form, headers: { origin: PRODUCTION_ORIGIN, ...(cookie ? { cookie } : {}) } });
}
const cookieHeader = async () => (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");

// Public browsing ------------------------------------------------------------------
assert.equal((await page.goto(BASE + "/explore")).status(), 200);
await page.goto(BASE + "/civita-browser/index.html#geometry-library");
await page.locator("#suggest-geometry").waitFor();
assert.equal((await context.cookies()).length, 0);
log("the Explore page and the embedded Browser load without an account or cookies");

// Preparation without authentication ---------------------------------------------------
await page.click("#suggest-geometry");
await page.locator("#geometry-dialog[open]").waitFor();
await page.getByText("Sign in to CIVITA to submit.").waitFor();
assert.equal(await page.locator("#submit-geometry").isDisabled(), true);
assert.equal(await page.locator("#geometry-sign-in").getAttribute("target"), "_blank");
assert.equal(await page.locator("#geometry-sign-in").getAttribute("href"), "/login?next=/account");
assert.match(await page.locator("#geometry-acknowledgment-text").innerText(), /^By submitting this contribution, I confirm that I am authorized to share the submitted material/);
assert.equal(await page.locator("#geometry-licensing").getAttribute("href"), "https://github.com/civita-network/civita/blob/main/LICENSING.md");
assert.equal(await page.locator("#geometry-guidelines").getAttribute("href"), "https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md");
await page.fill('input[name="name"]', "prism");
await page.setInputFiles('input[name="geometry"]', new URL("prism.json", fixtures).pathname);
await page.setInputFiles('input[name="figure"]', new URL("prism.tex", fixtures).pathname);
await page.click("#check-geometry");
await page.getByText("Your files passed the local checks.").waitFor();
log("a visitor can prepare and check files; submission explains that sign-in is required and links to the CIVITA login");

// Server refuses unauthenticated and forged submissions before any upload processing.
const anonymous = await serverSubmit();
assert.equal(anonymous.status, 401);
assert.equal((await anonymous.json()).authentication, "required");
assert.equal((await serverSubmit("sb-127-auth-token=forged")).status, 401);
const forgedIdentity = await fetch(BASE + "/api/geometry-submissions", { method: "POST", body: new FormData(), headers: { origin: PRODUCTION_ORIGIN, "x-user-id": shared.id, "content-type": "multipart/form-data; boundary=x" } });
assert.equal(forgedIdentity.status, 401);
log("unauthenticated, forged-cookie, and client-identity submissions are refused with HTTP 401");

// Sign in in another tab; the prepared files stay in the dialog.
const loginTab = await context.newPage();
await loginTab.goto(BASE + "/login?next=/account");
await loginTab.fill("#email", SHARED);
await loginTab.fill("#password", PASSWORD);
await loginTab.click('button[type="submit"]');
await loginTab.waitForURL(BASE + "/account");
await loginTab.close();
await page.click("#geometry-auth-check");
await page.getByText("Signed in. You can submit your geometry.").waitFor();
assert.equal(await page.locator('input[name="name"]').inputValue(), "prism");
assert.equal(await page.locator('input[name="geometry"]').evaluate((input) => input.files.length), 1, "prepared files are kept");
assert.equal(await page.locator("#submit-geometry").isDisabled(), false);
log("after signing in in a new tab, the same dialog keeps the prepared files and enables submission");

// The acknowledgment is mandatory in the interface.
await page.click("#submit-geometry");
assert.equal(await page.locator('input[name="acknowledgment"]').evaluate((input) => input.validity.valueMissing), true);
log("the contribution acknowledgment must be confirmed before submitting");

// With a verified session the server passes authentication and reaches the
// submission rate limiter (placeholder Upstash, so 503), proving the order.
const authenticated = await serverSubmit(await cookieHeader());
assert.equal(authenticated.status, 503);
assert.match((await authenticated.json()).error, /currently unavailable/);
log("a verified shared-account session passes authentication and proceeds to the existing submission checks");

// Browser confirmation display, with the final storage request stubbed.
let posted = null;
await page.route("**/api/geometry-submissions", async (route) => {
  if (route.request().method() !== "POST") return route.continue();
  posted = route.request().postData() ?? "";
  await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "SUB-GEO-2026-00000000-0000-4000-8000-000000000000", name: "prism", status: "pending" }) });
});
await page.check('input[name="acknowledgment"]');
await page.click("#submit-geometry");
await page.getByText("is pending scientific review").waitFor();
assert.match(posted, /name="acknowledgment"\r\n\r\naccepted/);
assert.doesNotMatch(posted, new RegExp(shared.id), "the browser sends no account identifier");
log("an acknowledged submission shows its pending identifier; the request carries no account identifier");

// Signed-out after the fact: a session that ends before submitting is reported, and the form is kept.
await page.unroute("**/api/geometry-submissions");
await page.click("#cancel-geometry");
await context.clearCookies();
await page.click("#suggest-geometry");
await page.getByText("Sign in to CIVITA to submit.").waitFor();
log("a signed-out visitor is asked to sign in again");

await page.goto(BASE + "/");
assert.deepEqual(errors, [], "no browser page errors");
await admin.auth.admin.deleteUser(shared.id);
await browser.close();
await db.end();
console.log("All geometry contribution checks passed.");
