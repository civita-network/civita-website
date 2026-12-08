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
const zipPath = new URL("civita_geometry_stepped_prism_fixture.zip", fixtures).pathname;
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
  await page.route("https://api.github.com/repos/civita-network/civita-schema/commits/main",
    route => route.fulfill({ json: { sha: "1".repeat(40) } }));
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

test("a confirmed contributor can check a ZIP and acknowledge it before submitting", async t => {
  const { page, frame, suggest } = await library(t, allow);
  const validation = { warnings: [{ category: "verification", message: "No supporting records were provided in validation/." }] };
  const posts = [];
  await page.route(/\/api\/geometry-submissions(?:\?.*)?$/u, route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { enabled: true } });
    posts.push(request.postData());
    return new URL(request.url()).searchParams.has("check")
      ? route.fulfill({ json: { validation } })
      : route.fulfill({ status: 201, json: { id: request.headers()["idempotency-key"], name: "stepped_prism_fixture", status: "pending", validation } });
  });
  await suggest.click();
  await frame.getByRole("dialog", { name: "Suggest New Geometry" }).waitFor();
  await frame.locator("#submit-geometry:enabled").waitFor();
  assert.equal(await frame.locator("#geometry-suggest-status").isVisible(), false);
  assert.equal(await frame.locator('input[type="file"]').count(), 1);
  await frame.locator('input[name="archive"]').setInputFiles(zipPath);
  await frame.locator('input[name="fullName"]').fill("Fixture Contact");
  await frame.getByRole("button", { name: "Check ZIP" }).click();
  await frame.getByText("Verification evidence: No supporting records were provided", { exact: false }).waitFor();
  assert.equal(posts.length, 1);
  assert.match(posts[0], /name="archive"/);
  assert.doesNotMatch(posts[0], /name="fullName"|name="acknowledgment"/);
  await frame.getByRole("button", { name: "Submit Geometry" }).click();
  assert.equal(await frame.locator('input[name="acknowledgment"]').evaluate(input => input.validity.valueMissing), true);
  await frame.locator('input[name="acknowledgment"]').check();
  await frame.getByRole("button", { name: "Submit Geometry" }).click();
  await frame.getByText("is pending scientific review", { exact: false }).waitFor();
  assert.equal(posts.length, 2);
  assert.match(posts[1], /name="acknowledgment"\r\n\r\naccepted/);
});

test("an ambiguous submission keeps its ID through refresh, navigation and retry", async t => {
  const { page, frame, suggest } = await library(t, allow);
  const uploadIds = [];
  await page.route("**/api/geometry-submissions", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { enabled: true } });
    const id = request.headers()["idempotency-key"];
    uploadIds.push(id);
    if (uploadIds.length === 1) return route.fulfill({ status: 503, body: "Service unavailable" });
    if (uploadIds.length === 2) return route.abort("connectionreset");
    return route.fulfill({ status: 201, json: { id, name: "stepped_prism_fixture", status: "pending" } });
  });

  async function prepare() {
    await suggest.click();
    await frame.locator("#submit-geometry:enabled").waitFor();
    await frame.locator('input[name="archive"]').setInputFiles(zipPath);
    await frame.locator('input[name="email"]').fill("private@example.test");
    await frame.locator('input[name="acknowledgment"]').check();
  }
  async function submit() {
    await frame.getByRole("button", { name: "Submit Geometry" }).click();
  }
  await prepare();
  await submit();
  await frame.getByText("Submission could not be confirmed.", { exact: false }).waitFor();
  const [id] = uploadIds;
  assert.match(id, /^SUB-GEO-[0-9]{4}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
  const storage = await frame.locator("body").evaluate(() => ({ ...sessionStorage }));
  assert.ok(Object.values(storage).includes(id));
  assert.doesNotMatch(JSON.stringify(storage), /private@example|stepped_prism_fixture/iu);

  await page.reload();
  await prepare();
  assert.match(await frame.locator("#geometry-retry").innerText(), new RegExp(id));
  await submit();
  await frame.getByText("contact the maintainer", { exact: false }).waitFor();
  await page.goto(new URL("/", base).href);
  await page.goto(new URL("/explore#geometry-library", base).href);
  await prepare();
  await submit();
  await frame.getByText(id + " • stepped_prism_fixture is pending scientific review.").waitFor();
  assert.deepEqual(uploadIds, [id, id, id]);
  assert.equal(await frame.locator("body").evaluate(() => sessionStorage.getItem("civita.geometry.pendingSubmission")), null);

  await frame.getByRole("button", { name: "Close", exact: true }).click();
  await prepare();
  await submit();
  await frame.getByText("is pending scientific review", { exact: false }).waitFor();
  assert.notEqual(uploadIds[3], id);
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

test("disabled intake permits only local ZIP checks", async t => {
  const { page, frame, suggest } = await library(t, allow);
  let posts = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/geometry-submissions" && request.method() === "POST") posts++;
  });
  const [availability] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/api/geometry-submissions" && response.request().method() === "GET"),
    suggest.click(),
  ]);
  assert.equal(availability.status(), 200);
  assert.equal((await availability.json()).enabled, false);
  await frame.getByText("Submissions are temporarily unavailable.", { exact: false }).waitFor();
  await frame.locator('input[name="archive"]').setInputFiles(zipPath);
  await frame.getByRole("button", { name: "Check ZIP" }).click();
  await frame.getByText("Local ZIP checks passed", { exact: false }).waitFor();
  assert.equal(await frame.getByRole("button", { name: "Submit Geometry" }).isDisabled(), true);
  assert.equal(posts, 0);
});

const skillZip = "https://raw.githubusercontent.com/civita-network/civita-skills/a4847fb19e50a19cc17ef7d638d2cfe72e0af358/skills/geometry-authoring/distribution/civita-geometry-authoring-v0.2.0.zip";

test("the Geometry Authoring Skill control opens instructions before the official download", async t => {
  const { page, frame } = await library(t, deny);
  const downloads = [];
  page.on("download", download => downloads.push(download));
  const trigger = frame.locator("#geometry-skill-open");
  assert.equal(await trigger.getAttribute("href"), skillZip);
  assert.equal(await trigger.getAttribute("download"), "civita-geometry-authoring-v0.2.0.zip");
  assert.equal(await trigger.getAttribute("aria-haspopup"), "dialog");

  await trigger.click();
  const skill = frame.getByRole("dialog", { name: "Geometry Authoring Skill" });
  await skill.waitFor();
  assert.equal(downloads.length, 0);
  for (const text of ["civita-geometry-authoring-v0.2.0.zip", "civita_geometry_<geometry_name>.zip", "ChatGPT or Claude",
    "sketch, technical drawing", "Standardized Geometry Library", "explicitly confirm", "INTERACTION.md", "REPORT.md",
    "remove confidential or unauthorized information", "Suggest New Geometry"]) {
    assert.ok((await skill.innerText()).includes(text), text);
  }
  const download = skill.getByRole("link", { name: "Download Skill ZIP" });
  assert.equal(await download.getAttribute("href"), skillZip);
  assert.equal(await download.getAttribute("download"), "civita-geometry-authoring-v0.2.0.zip");
  assert.equal(await frame.locator("#geometry-dialog").isVisible(), false);

  await page.keyboard.press("Escape");
  await skill.waitFor({ state: "hidden" });
  await trigger.click();
  await skill.getByRole("button", { name: "Close", exact: true }).click();
  await skill.waitFor({ state: "hidden" });
  assert.equal(await frame.locator(":focus").getAttribute("id"), "geometry-skill-open");
});

test("the skill dialog downloads the official ZIP and fits a phone screen", async t => {
  const { page, frame } = await library(t, deny);
  await page.route(skillZip, route => route.fulfill({
    body: Buffer.from("PK\x05\x06" + "\0".repeat(18), "binary"),
    headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="civita-geometry-authoring-v0.2.0.zip"' },
  }));
  await frame.locator("#geometry-skill-open").click();
  const skill = frame.getByRole("dialog", { name: "Geometry Authoring Skill" });
  await skill.waitFor();
  const box = await skill.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `dialog width ${box.width}`);
  assert.equal(await skill.locator(".geometry-form-content").evaluate(e => e.scrollWidth <= e.clientWidth), true);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    skill.getByRole("link", { name: "Download Skill ZIP" }).click(),
  ]);
  assert.equal(download.url(), skillZip);
  assert.equal(download.suggestedFilename(), "civita-geometry-authoring-v0.2.0.zip");
});

async function expectFocusContained(page, frame, dialogSelector) {
  const inner = page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
  const where = () => inner.evaluate(selector => {
    const active = document.activeElement;
    return { framed: document.hasFocus(), inside: Boolean(active?.closest(selector)), key: active?.id || active?.getAttribute("name") || active?.textContent.trim() };
  }, dialogSelector);
  for (const key of ["Tab", "Shift+Tab"]) {
    const visited = [];
    for (let step = 0; step < 30; step++) {
      await page.keyboard.press(key);
      const position = await where();
      assert.equal(position.framed, true, `${key} step ${step} left the embedded Browser`);
      assert.equal(position.inside, true, `${key} step ${step} left the dialog`);
      visited.push(position.key);
    }
    assert.ok(new Set(visited).size < visited.length, `${key} wraps within the dialog`);
  }
  assert.equal(await frame.locator(dialogSelector).isVisible(), true);
}

test("keyboard focus stays within the Geometry Authoring Skill dialog", async t => {
  const { page, frame } = await library(t, deny);
  await frame.locator("#geometry-skill-open").click();
  await frame.locator("#geometry-skill-dialog[open]").waitFor();
  await expectFocusContained(page, frame, "#geometry-skill-dialog");
  await page.keyboard.press("Escape");
  await frame.locator("#geometry-skill-dialog").waitFor({ state: "hidden" });
  assert.equal(await frame.locator(":focus").getAttribute("id"), "geometry-skill-open");
});

test("keyboard focus stays within the Suggest New Geometry dialog", async t => {
  const { page, frame, suggest } = await library(t, allow);
  await frame.locator("#suggest-geometry:enabled").waitFor();
  await suggest.click();
  await frame.getByRole("dialog", { name: "Suggest New Geometry" }).waitFor();
  await frame.getByText("Submissions are temporarily unavailable.", { exact: false }).waitFor();
  await expectFocusContained(page, frame, "#geometry-dialog");
  await frame.getByRole("button", { name: "Cancel" }).click();
  await frame.locator("#geometry-dialog").waitFor({ state: "hidden" });
});
