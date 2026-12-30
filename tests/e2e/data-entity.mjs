// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties, vocabularies and synthetic records are read from the authoritative Experimental Database JSON.
// The draft Data entity (CIVITA-ADR-EDB-0023, Phase I) is public with its seven vocabularies and the representative
// synthetic records DAT-R01 to DAT-R16, evaluated in the browser with tools/data/core.mjs at a resolved commit. The
// Physical Quantities Library (Task 08.10) is checked once it exists on civita-schema main.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const commitApi = "https://api.github.com/repos/civita-network/civita-experimental-database-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const fetchJson = async path => (await fetch(raw + path)).json();

const schema = await fetchJson("data.schema.json");
const properties = Object.keys(schema.properties);
assert.deepEqual(schema.required, ["data_id", "source_id", "test_id", "columns", "storage"]);
const index = await fetchJson("examples/data/index.json");
assert.equal(index.records.length, 16);
const vocabularies = ["Source Presentation Types", "Extraction Methods", "Quantity Origins", "Data Column Types",
  "Statistical Descriptors", "Data Column Roles", "Data Storage Types"];
const physicalQuantities = await fetch("https://raw.githubusercontent.com/civita-network/civita-schema/main/libraries/" +
  "physical_quantities/physical_quantities.json");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function newPage(options) {
  const context = await browser.newContext(options);
  const failed = [];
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
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400) failed.push(response.url() + " HTTP " + response.status());
  });
  return { page, errors, failed };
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

try {
  for (const width of [1440, 390]) {
    const view = await newPage(width < 1000
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);

    // Entity page: notice, properties, vocabularies in schema order and related entities.
    await page.goto(new URL("/explore#data", base).href);
    await loaded(page, frame, new RegExp("^" + properties.length + " properties"));
    assert.equal(await frame.locator("#page-title").textContent(), "Data");
    assert.match(await frame.locator("#notice").textContent(),
      /CIVITA-ADR-EDB-0023[\s\S]*not yet been independently verified or formally accepted[\s\S]*not a formal release/);
    const group = name => frame.locator("#resource-links .resource-link-group").filter({ hasText: name }).locator("button");
    const labels = await group("Controlled vocabularies").allTextContents();
    assert.deepEqual(labels.slice(0, vocabularies.length), vocabularies);
    assert.deepEqual(await group("Related entities").allTextContents(), ["Tests", "Measurement Devices"]);

    // Representative synthetic records: every record is evaluated by the shared module without a failed check.
    await frame.locator("#examples > summary").click();
    const panel = frame.locator("#examples .data-examples");
    await panel.locator("select option").first().waitFor({ state: "attached", timeout: 30000 });
    assert.match(await panel.textContent(), /not experimental data/);
    for (const record of index.records) {
      await panel.locator("select").selectOption(record.file);
      const id = record.file.replace(".json", "");
      await panel.filter({ hasText: id }).filter({ hasText: "Local and file checks" }).waitFor({ timeout: 30000 });
      assert.match(await panel.textContent(), /no failed check/, record.configuration);
    }
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `data-entity-${width}`);

    // A Data vocabulary by direct link.
    await page.goto(new URL("/explore#statistical_descriptors", base).href);
    await loaded(page, frame, "10 terms");

    // The Physical Quantities Library, once it exists on civita-schema main.
    if (physicalQuantities.ok) {
      await page.goto(new URL("/explore#physical-quantities", base).href);
      const library = await physicalQuantities.clone().json();
      await loaded(page, frame, new RegExp("^" + library.entries.length + " "));
      if (!library.entries.length) assert.match(await frame.locator("#notice").textContent(), /No entry is adopted yet/);
    } else {
      console.log("Physical Quantities Library not yet on civita-schema main; its page is not checked.");
    }
    assert.deepEqual(view.errors.filter(text => physicalQuantities.ok || !/404/.test(text)), []);
    assert.deepEqual(view.failed.filter(url => !/\/_vercel\/|favicon/.test(url)), []);
    console.log("Data entity passed at width", width);
    await page.close();
  }
  console.log(`Data (${properties.length} properties, ${vocabularies.length} vocabularies, ${index.records.length} synthetic records; ` +
    `schema ${schema.metadata.version} ${schema.metadata.status}) passed.`);
} finally {
  await browser.close();
}
