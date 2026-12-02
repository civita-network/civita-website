// Run against a local website started with GEOMETRY_SUBMISSIONS_ENABLED=0.
// Requires Playwright and Chromium. Access responses are stubbed; no accounts are used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
if (base.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(base.hostname)) {
  throw new Error("Use a local website only");
}

const fixtures = new URL("../fixtures/geometry/", import.meta.url);
const prism = JSON.parse(readFileSync(new URL("prism.json", fixtures), "utf8"));
const granted = { authorized: true, scope: ["candidate_contributions"] };
const allow = route => route.fulfill({ json: granted });
const deny = route => route.fulfill({ status: 401, json: { authorized: false } });
const signInMessage = "Sign in to suggest a new geometry.";
const accessError = "Contribution access could not be confirmed. Select Refresh to try again.";
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
});
after(() => browser?.close());

async function library(t, access) {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  t.after(() => page.close());
  await page.route("https://raw.githubusercontent.com/**", route => {
    if (!route.request().url().endsWith("/geometry_library.json")) return route.abort();
    return route.fulfill({ json: { geometries: [prism] } });
  });
  await page.route("**/api/contributions/access", access);
  assert.equal((await page.goto(new URL("/explore#geometry-library", base).href)).status(), 200);
  const frame = page.frameLocator('iframe[title="CIVITA scientific resources"]');
  const suggest = frame.locator("#suggest-geometry");
  await suggest.waitFor();
  return { page, frame, suggest };
}

async function expectSignedOut(frame, suggest) {
  const note = frame.locator("#geometry-suggest-status");
  await note.getByText(signInMessage, { exact: true }).waitFor();
  const link = note.getByRole("link", { name: "Sign in", exact: true });
  assert.equal(await link.getAttribute("href"), "/login");
  assert.equal(await link.getAttribute("target"), "_top");
  assert.equal(await suggest.isDisabled(), true);
  assert.equal(await frame.locator("#geometry-dialog").isVisible(), false);
}

test("a signed-out visitor can browse geometries and sees the sign-in link beside the disabled button", async t => {
  const { frame, suggest } = await library(t, deny);
  await expectSignedOut(frame, suggest);
  await frame.getByText("Prism", { exact: true }).waitFor();
  assert.equal(await frame.getByRole("searchbox", { name: "Search geometries" }).isEnabled(), true);
});

test("a confirmed contributor can open the existing dialog", async t => {
  const { page, frame, suggest } = await library(t, allow);
  await page.route("**/api/geometry-submissions", route => route.fulfill({
    json: { enabled: true, namePattern: "^[a-z][a-z0-9]*(_[a-z0-9]+)*$" },
  }));
  await suggest.click();
  await frame.getByRole("dialog", { name: "Suggest New Geometry" }).waitFor();
  await frame.locator("#submit-geometry:enabled").waitFor();
  assert.equal(await frame.locator("#geometry-suggest-status").isVisible(), false);
  assert.equal(await frame.getByRole("button", { name: "Check files" }).isEnabled(), true);
});

test("an expired session is refused on recheck before the dialog opens", async t => {
  let active = true;
  const { frame, suggest } = await library(t, route => active ? allow(route) : deny(route));
  await frame.locator("#suggest-geometry:enabled").waitFor();
  active = false;
  await suggest.click();
  await expectSignedOut(frame, suggest);
});

test("authorization service failure or an invalid scope leaves the button disabled", async t => {
  for (const [name, access] of [
    ["service unavailable", route => route.fulfill({ status: 503 })],
    ["network failure", route => route.abort()],
    ["malformed body", route => route.fulfill({ body: "not JSON" })],
    ["scope missing", route => route.fulfill({ json: { authorized: true, scope: [] } })],
    ["authorization false", route => route.fulfill({ json: { ...granted, authorized: false } })],
  ]) {
    await t.test(name, async t => {
      const { frame, suggest } = await library(t, access);
      await frame.getByText(accessError, { exact: true }).waitFor();
      assert.equal(await suggest.isDisabled(), true);
      assert.equal(await frame.locator("#geometry-dialog").isVisible(), false);
    });
  }
});

test("the button stays disabled while checking contribution access", async t => {
  const pending = Promise.withResolvers();
  try {
    const { frame, suggest } = await library(t, async route => {
      await pending.promise;
      await allow(route);
    });
    await frame.getByText("Checking contribution access…", { exact: true }).waitFor();
    assert.equal(await suggest.isDisabled(), true);
    assert.equal(await frame.locator("#geometry-dialog").isVisible(), false);
    pending.resolve();
    await frame.locator("#suggest-geometry:enabled").waitFor();
  } finally {
    pending.resolve();
  }
});

test("a contributor can check files while the real local intake endpoint reports disabled", async t => {
  const { page, frame, suggest } = await library(t, allow);
  const [availability] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/api/geometry-submissions" && response.request().method() === "GET"),
    suggest.click(),
  ]);
  assert.equal(availability.status(), 200);
  assert.equal((await availability.json()).enabled, false);
  await frame.getByText("Submissions are temporarily unavailable. You can still prepare and check your files.", { exact: true }).waitFor();
  await frame.locator('input[name="name"]').fill("prism");
  await frame.locator('input[name="geometry"]').setInputFiles(new URL("prism.json", fixtures).pathname);
  await frame.locator('input[name="figure"]').setInputFiles(new URL("prism.tex", fixtures).pathname);
  await frame.getByRole("button", { name: "Check files" }).click();
  await frame.getByText("Your files passed the local checks.", { exact: false }).waitFor();
  assert.equal(await frame.getByRole("button", { name: "Submit Geometry" }).isDisabled(), true);
});
