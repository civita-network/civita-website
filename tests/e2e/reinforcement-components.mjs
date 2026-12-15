// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties are read from the authoritative Experimental Database schema JSON.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const schemaUrl = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/reinforcement_components.schema.json";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;

const schema = await (await fetch(schemaUrl)).json();
const library = schema["x-civita-reinforcement-library"];
assert.match(library, /\/civita-schema\/main\/libraries\/reinforcements\/reinforcement_library\.json$/);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function newPage(options) {
  const context = await browser.newContext(options);
  await context.route(url => url.protocol === "https:", async route => {
    const url = route.request().url();
    if (pinnedRevision && url.startsWith(commitApi)) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sha: pinnedRevision }) });
    }
    if (process.env.CIVITA_TEST_USE_FETCH_PROXY !== "1") return route.continue();
    const response = await fetch(url);
    const headers = Object.fromEntries(response.headers);
    delete headers["content-encoding"];
    delete headers["content-length"];
    await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  return { page, errors };
}

const frameOf = page => page.frameLocator('iframe[title="CIVITA scientific resources"]');
const screenshot = (page, name) => process.env.CIVITA_TEST_SCREENSHOTS &&
  page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, name + ".png"), fullPage: true });

async function loaded(page, frame, pattern) {
  await frame.locator("#count").filter({ hasText: pattern }).waitFor({ timeout: 30000 });
  const inner = page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
  await inner.waitForFunction(() => document.querySelector("#spinner").hidden, null, { timeout: 30000 });
  assert.equal(await frame.locator("#status-box.error").count(), 0, await frame.locator("#status-message").textContent());
}

const properties = Object.keys(schema.properties);
const countText = properties.length + " properties";

try {
  const { page, errors } = await newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(new URL("/explore#reinforcement-components", base).href);
  const frame = frameOf(page);
  await loaded(page, frame, countText);

  // Entity metadata, position, and properties.
  assert.equal(await frame.locator("#page-title").textContent(), "Reinforcement Components");
  assert.equal(await frame.locator("#navigation .resource[aria-current=page]").textContent(), "Reinforcement Components");
  const entities = await frame.locator("#tree-experimental-database .resource").allTextContents();
  assert.equal(entities.indexOf("Reinforcement Components") + 1, entities.indexOf("Reinforcement Materials"));
  const metadata = await frame.locator("#metadata").textContent();
  for (const value of ["Entity definition", "Version " + schema.metadata.version, schema.metadata.status]) assert.ok(metadata.toLowerCase().includes(value.toLowerCase()), value);
  assert.equal(await frame.locator("#description").textContent(), schema.metadata.description);
  assert.deepEqual(await frame.locator("#entries .entry-title").allTextContents(), properties);
  for (const key of properties) {
    const entry = frame.locator("#entries details.entry").filter({ has: frame.locator(".entry-title", { hasText: new RegExp("^" + key + "$") }) });
    const badges = await entry.locator(".identifier").allTextContents();
    assert.ok(badges.includes(schema.required.includes(key) ? "Required" : "Optional"), key);
    if (schema.properties[key].pattern) {
      await entry.locator("> summary").click();
      await entry.locator("> .entry-body").waitFor();
      assert.ok((await entry.locator("> .entry-body").textContent()).includes(schema.properties[key].pattern), key);
    }
  }

  // The global Reinforcement Library annotation and related resources.
  await frame.locator("#conventions > summary").click();
  const link = frame.locator("#conventions-content a", { hasText: library });
  assert.equal(await link.getAttribute("href"), library);
  assert.ok((await frame.locator("#conventions-content").textContent()).includes("Reinforcement library"));
  await screenshot(page, "reinforcement-components");
  await frame.locator("#resource-links").getByRole("button", { name: "Reinforcement Library" }).click();
  await loaded(page, frame, /parametrizations/);
  assert.equal(new URL(page.url()).hash, "#reinforcement-library");
  await page.goBack();
  await loaded(page, frame, countText);
  assert.equal(await frame.locator("#page-title").textContent(), "Reinforcement Components");
  await page.reload();
  await loaded(page, frame, countText);
  assert.deepEqual(errors, []);

  // Narrow screens keep the page within the viewport.
  const narrow = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await narrow.page.goto(new URL("/explore#reinforcement-components", base).href);
  await loaded(narrow.page, frameOf(narrow.page), countText);
  const overflow = await narrow.page.frames().find(candidate => candidate.url().includes("/civita-browser/"))
    .evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, "horizontal overflow " + overflow);
  assert.deepEqual(narrow.errors, []);
  console.log(`Reinforcement Components (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}) passed.`);
} finally {
  await browser.close();
}
