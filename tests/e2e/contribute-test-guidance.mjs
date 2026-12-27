// Run against a production build or the public Website with Playwright and Chromium.
// Contribute a New Test on the Tests page (T-05/T-08): Test Development Skill download and checksum, exact GitHub
// submission prompt with clipboard fallback, focus handling, links, Geometry dialog unaffected, and a mobile layout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const archive = "https://github.com/civita-network/civita-contributions";
const guide = archive + "/blob/main/CONTRIBUTING.md";
const categoryGuide = archive + "/blob/main/civita-test-contributions/README.md";
const skillCommit = "055ec692dbbaa51dde4a27b6394db4a2c4ed34f2";
const skillFile = "civita-test-development-v0.1.1.zip";
const skillChecksum = "069288b6e6ad2c5da7578075c95bccf681c977cd7d205559ddd15794169c7d84";
const promptURL = "https://raw.githubusercontent.com/civita-network/civita-skills/d15dd610b559b1c6036da74921e513681df595ba/skills/test-development/SUBMISSION_PROMPT.md";
const promptResponse = await fetch(promptURL);
assert.ok(promptResponse.ok);
const expectedPrompt = await promptResponse.text();
assert.match(expectedPrompt, /civita-test-contributions\/submissions\//);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  // Allow the runner's HTTP proxy to transport requests when Chromium cannot use it.
  if (process.env.CIVITA_TEST_USE_FETCH_PROXY === "1") {
    await page.context().route(url => url.protocol === "https:", async route => {
      const response = await fetch(route.request().url());
      const headers = Object.fromEntries(response.headers);
      delete headers["content-encoding"];
      delete headers["content-length"];
      await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    });
  }
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base.origin });
  await page.goto(new URL("/explore#tests", base).href);
  const frame = page.frameLocator('iframe[title="CIVITA scientific resources"]');
  const trigger = frame.getByRole("button", { name: "Contribute a New Test" });
  await trigger.waitFor();
  assert.equal(await frame.locator(".test-action:visible").count(), 1);
  assert.equal(await frame.locator(".geometry-action:visible").count(), 0);
  assert.equal(await frame.locator("input[type=file]").count(), 0);
  assert.equal(await page.getByRole("link", { name: /sign in|register/i }).count(), 0);
  if (process.env.CIVITA_TEST_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, "tests-page.png") });

  const dialog = frame.getByRole("dialog", { name: "Contribute a New Test" });
  await trigger.click();
  await dialog.waitFor();
  const content = dialog.locator(".geometry-form-content");
  assert.ok(await content.evaluate(element => element === document.activeElement));
  assert.deepEqual(await dialog.locator(".geometry-skill-steps > li > h3").allTextContents(), [
    "Check existing test types",
    "Prepare the Test contribution",
    "Review the Test contribution ZIP",
    "Obtain repository access",
    "Submit the Test contribution ZIP",
    "Verify administrative acceptance",
  ]);
  if (process.env.CIVITA_TEST_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, "test-dialog.png") });
  const steps = dialog.locator(".geometry-skill-steps > li");
  await steps.nth(1).getByText(/Test Auditing Skill/).waitFor();
  assert.match(await steps.nth(1).textContent(), /optional/);
  const download = steps.nth(1).getByRole("link", { name: "Download Test Development Skill" });
  assert.equal(await download.getAttribute("href"),
    `https://raw.githubusercontent.com/civita-network/civita-skills/${skillCommit}/skills/test-development/distribution/${skillFile}`);
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), download.click()]);
  assert.equal(file.suggestedFilename(), skillFile);
  assert.equal(createHash("sha256").update(await readFile(await file.path())).digest("hex"), skillChecksum);
  assert.match(await steps.nth(2).textContent(), /<lastname>_<YYYY>_<MM>_<DD>_<n>_<test_name>\.zip/);
  assert.equal(await steps.nth(3).getByRole("link", { name: "contact@civita.network" }).getAttribute("href"), "mailto:contact@civita.network");
  assert.equal(await steps.nth(4).getByRole("link", { name: "manual GitHub submission guide" }).getAttribute("href"), guide);
  assert.equal(await steps.nth(4).getByRole("link", { name: "civita-contributions" }).getAttribute("href"), archive);
  assert.equal(await steps.nth(4).getByRole("link", { name: "Tests category requirements" }).getAttribute("href"), categoryGuide);
  assert.match(await steps.nth(4).textContent(), /civita-test-contributions\/submissions\//);
  assert.equal(await steps.nth(5).getByRole("link", { name: "validation troubleshooting instructions" }).getAttribute("href"), guide + "#troubleshoot-validation");
  assert.match(await steps.nth(5).textContent(), /archival only/);

  const copy = steps.nth(4).getByRole("button", { name: "Copy GitHub Submission Prompt" });
  await copy.click();
  await dialog.getByText("Submission prompt copied.").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expectedPrompt);
  await copy.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
  await copy.click();
  const fallback = dialog.getByRole("textbox", { name: "GitHub submission prompt" });
  await fallback.waitFor();
  assert.equal(await fallback.inputValue(), expectedPrompt);
  assert.ok(await fallback.evaluate(element => element === document.activeElement &&
    element.selectionStart === 0 && element.selectionEnd === element.value.length));

  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Tab");
  assert.ok(await content.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(element => element === document.activeElement));

  await trigger.click();
  await steps.nth(0).getByRole("link", { name: "Test Types", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForURL("**#test_types");
  assert.equal(await frame.locator(".test-action:visible").count(), 0);

  // The Geometry dialog is unaffected and the Test action stays on the Tests page.
  await page.goto(new URL("/explore#geometry-library", base).href);
  const geometryTrigger = frame.getByRole("button", { name: "Contribute a New Geometry" });
  await geometryTrigger.waitFor();
  assert.equal(await frame.locator(".test-action:visible").count(), 0);
  await geometryTrigger.click();
  const geometryDialog = frame.getByRole("dialog", { name: "Contribute a New Geometry" });
  await geometryDialog.waitFor();
  assert.match(await geometryDialog.getByRole("link", { name: "Download Geometry Authoring Skill" }).getAttribute("href"),
    /75eea9ec9ff3035b23395ab683104ce3d1d004b1\/.*v0\.7\.0\.zip$/);
  await geometryDialog.getByRole("button", { name: "Close" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL("/explore#tests", base).href);
  await trigger.click();
  await dialog.waitFor();
  const box = await dialog.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390);
  if (process.env.CIVITA_TEST_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, "test-dialog-mobile.png") });
  await dialog.getByRole("button", { name: "Close" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("Test contributor journey, download checksum, exact clipboard, fallback, focus, Geometry dialog, and responsive layout passed.");
} finally {
  await browser.close();
}
