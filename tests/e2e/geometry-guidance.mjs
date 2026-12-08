// Run against a production build or the public Website with Playwright and Chromium.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const archive = "https://github.com/civita-network/civita-contributions";
const guide = archive + "/blob/main/CONTRIBUTING.md";
const promptURL = "https://raw.githubusercontent.com/civita-network/civita-skills/0375c960825c6cc221e7ebd49330d6c3ad4d7868/skills/geometry-authoring/SUBMISSION_PROMPT.md";
const promptResponse = await fetch(promptURL);
assert.ok(promptResponse.ok);
const expectedPrompt = await promptResponse.text();

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,

});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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
  await page.goto(new URL("/contribute", base).href);
  assert.equal(await page.getByRole("link", { name: "Open Geometry Library" }).getAttribute("href"), "/explore#geometry-library");
  assert.equal(await page.getByText("Copy Submission Prompt").count(), 0);
  assert.equal(await page.getByRole("link", { name: /sign in|register/i }).count(), 0);
  if (process.env.CIVITA_TEST_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, "contribute.png") });
  await page.getByRole("link", { name: "Open Geometry Library" }).click();
  const frame = page.frameLocator('iframe[title="CIVITA scientific resources"]');
  const trigger = frame.getByRole("button", { name: "Contribute a New Geometry" });
  await trigger.waitFor();
  assert.equal(await frame.locator(".geometry-action:visible").count(), 1);
  assert.equal(await frame.locator("input[type=file]").count(), 0);
  const dialog = frame.getByRole("dialog", { name: "Contribute a New Geometry" });
  await trigger.click();
  await dialog.waitFor();
  const content = dialog.locator(".geometry-form-content");
  assert.ok(await content.evaluate(element => element.scrollHeight > element.clientHeight));
  assert.ok(await content.evaluate(element => element === document.activeElement));
  assert.deepEqual(await dialog.locator(".geometry-skill-steps > li > h3").allTextContents(), [
    "Check existing geometries",
    "Prepare the Geometry contribution",
    "Review the Geometry contribution ZIP",
    "Obtain repository access",
    "Submit the Geometry contribution ZIP",
    "Verify administrative acceptance",
  ]);
  if (process.env.CIVITA_TEST_SCREENSHOTS) await page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, "geometry-dialog.png") });
  const steps = dialog.locator(".geometry-skill-steps > li");
  const download = steps.nth(1).getByRole("link", { name: "Download Geometry Authoring Skill" });
  assert.match(await download.getAttribute("href"), /d920d4a14ddc72b1f247c4fe08fb457ac2c3f5f1\/.*v0\.6\.0\.zip$/);
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), download.click()]);
  assert.equal(file.suggestedFilename(), "civita-geometry-authoring-v0.6.0.zip");
  assert.equal(createHash("sha256").update(await readFile(await file.path())).digest("hex"),
    "b8394c8ea461eeab34af3471faf60c2ec3ddeab44444bf8c9e7264531eb380a4");
  assert.equal(await steps.nth(3).getByRole("link", { name: "contact@civita.network" }).getAttribute("href"), "mailto:contact@civita.network");
  assert.equal(await steps.nth(4).getByRole("link", { name: "manual GitHub submission guide" }).getAttribute("href"), guide);
  assert.equal(await steps.nth(4).getByRole("link", { name: "civita-contributions" }).getAttribute("href"), archive);
  assert.equal(await steps.nth(5).getByRole("link", { name: "validation troubleshooting instructions" }).getAttribute("href"), guide + "#troubleshoot-validation");

  const copy = steps.nth(4).getByRole("button", { name: "Copy Submission Prompt" });
  await copy.click();
  await dialog.getByText("Submission prompt copied.").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expectedPrompt);
  await copy.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
  await copy.click();
  const fallback = dialog.getByRole("textbox", { name: "Submission prompt" });
  await fallback.waitFor();
  assert.equal(await fallback.inputValue(), expectedPrompt);
  assert.ok(await fallback.evaluate(element => element === document.activeElement &&
    element.selectionStart === 0 && element.selectionEnd === element.value.length));

  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Tab");
  assert.ok(await content.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await dialog.getByRole("button", { name: "Close" }).evaluate(element => element === document.activeElement));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(element => element === document.activeElement));

  await trigger.click();
  await steps.nth(0).getByRole("link", { name: "Generic Geometry Library", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#geometry-library");
  await trigger.click();
  await steps.nth(0).getByRole("link", { name: "Standardized Geometry Library" }).click();
  await page.waitForURL("**#standard-geometry-library");
  await frame.getByText(/dedicated authoring and contribution workflow for standardized geometries/).waitFor();
  assert.equal(await frame.locator(".geometry-action:visible").count(), 0);
  await dialog.waitFor({ state: "hidden" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL("/explore#geometry-library", base).href);
  await trigger.click();
  const box = await dialog.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390);
  await dialog.getByRole("button", { name: "Close" }).click();
  await dialog.waitFor({ state: "hidden" });
  console.log("Geometry contributor journey, download checksum, exact clipboard, fallback, focus, and responsive layout passed.");
} finally {
  await browser.close();
}
