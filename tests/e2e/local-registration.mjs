// Local-development registration (CIVITA_REGISTRATION=local). Start the website as
// for tests/e2e/auth-flow.mjs, adding CIVITA_REGISTRATION=local. Production never
// enables registration: the setting is ignored unless the deployment is local.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const BASE = "http://127.0.0.1:3000";
const MAIL = "http://127.0.0.1:54324";
const DATABASE = process.env.CIVITA_TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(DATABASE).hostname)) throw new Error("Local disposable database only");
const db = new pg.Client({ connectionString: DATABASE });
await db.connect();
const EMAIL = "local-registration@example.test";
const PASSWORD = "local registration 2026";
await db.query("DELETE FROM auth.users WHERE email = $1", [EMAIL]);
await db.query("DELETE FROM infrastructure.rate_limit_counters");
await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });

const browser = await chromium.launch();
const page = await (await browser.newContext({ extraHTTPHeaders: { "x-test-client-ip": "198.51.100.30" } })).newPage();
await page.goto(BASE + "/register");
await page.getByText("Local development registration").waitFor();
await page.fill("#email", EMAIL);
await page.fill("#password", PASSWORD);
await page.fill("#passwordConfirmation", PASSWORD);
await page.click('button[type="submit"]');
await page.getByText("Check your email").waitFor();

let link = null;
for (let i = 0; i < 40 && !link; i += 1) {
  const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
  const message = list.messages?.find((m) => m.Subject.includes("Confirm your CIVITA email address"));
  if (message) link = (await (await fetch(`${MAIL}/api/v1/message/${message.ID}`)).json()).HTML.match(/href="([^"]+\/auth\/confirm[^"]+)"/)[1].replaceAll("&amp;", "&");
  else await new Promise((resolve) => setTimeout(resolve, 250));
}
await page.goto(link);
await page.waitForURL(BASE + "/account");
await page.getByText(`Signed in as ${EMAIL}`).waitFor();
assert.notEqual((await db.query("SELECT email_confirmed_at FROM auth.users WHERE email = $1", [EMAIL])).rows[0].email_confirmed_at, null);
console.log("✓ local registration with email and password, verification email, and sign-in");
await db.query("DELETE FROM auth.users WHERE email = $1", [EMAIL]);
await browser.close();
await db.end();
