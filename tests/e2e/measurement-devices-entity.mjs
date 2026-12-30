// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties, types and parameters are read from the authoritative Experimental Database JSON. The draft
// Measurement Devices entity and its Measurement Device Types vocabulary (CIVITA-ADR-EDB-0022, MD-T03) are public:
// eight common properties, 18 canonical types and five optional, strictly positive type-specific parameters.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const commitApi = "https://api.github.com/repos/civita-network/civita-experimental-database-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const fetchJson = async path => (await fetch(raw + path)).json();

const schema = await fetchJson("measurement_devices.schema.json");
const properties = Object.keys(schema.properties);
assert.deepEqual(properties, ["measurement_device_id", "source_id", "test_id", "measurement_device_type", "measurement_points",
  "measurement_direction", "parameters", "notes"]);
assert.deepEqual(schema.required, ["measurement_device_id", "source_id", "test_id", "measurement_device_type"]);
const vocabularyPath = schema.properties.measurement_device_type["x-civita-vocabulary"];
const sourceUrl = "https://github.com/civita-network/civita-experimental-database-schema/blob/main/measurement_devices.schema.json";
const vocabulary = await fetchJson(vocabularyPath);
const types = vocabulary.entries.map(({ term }) => term);
assert.equal(types.length, 18);
// The five approved device-parameter associations (MD-04) with their dimensions and canonical units.
const parameters = {
  load_cell: ["force_capacity", "force", "N"], displacement_transducer: ["measurement_range", "length", "mm"],
  extensometer: ["gauge_length", "length", "mm"], strain_gauge: ["gauge_length", "length", "mm"],
  pressure_transducer: ["pressure_capacity", "pressure", "MPa"],
};
const typeDefinitions = schema.$defs.measurement_device_types.$defs;
for (const term of types) {
  const declared = Object.keys(typeDefinitions[term].properties.parameters.properties ?? {});
  assert.deepEqual(declared, parameters[term] ? [parameters[term][0]] : [], term);
}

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
  const requests = [];
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfinished", request => requests.push(request.url()));
  page.on("requestfailed", request => failed.push(request.url() + " " + request.failure()?.errorText));
  page.on("response", response => {
    if (response.status() >= 400) failed.push(response.url() + " HTTP " + response.status());
  });
  return { page, errors, requests, failed };
}

const frameOf = page => page.frameLocator('iframe[title="CIVITA scientific resources"]');
const screenshot = (page, name) => process.env.CIVITA_TEST_SCREENSHOTS &&
  page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, name + ".png"), fullPage: true });
// Inner locators of a filter are created from the frame and evaluated within each candidate card.
const entry = (frame, scope, key) => scope.locator("details.entry").filter({
  has: frame.locator("> summary .entry-title", { hasText: new RegExp("^" + key + "$") })
}).first();

async function loaded(page, frame, pattern) {
  await frame.locator("#count").filter({ hasText: pattern }).waitFor({ timeout: 30000 });
  const inner = page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
  await inner.waitForFunction(() => document.querySelector("#spinner").hidden, null, { timeout: 30000 });
  assert.equal(await frame.locator("#status-box.error").count(), 0, await frame.locator("#status-message").textContent());
}

try {
  for (const width of [1440, 390, 360]) {
    const mobile = width < 1000;
    const view = await newPage(mobile
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);

    // Menu navigation to Measurement Devices, between Boundary Interfaces and Loading Histories in hierarchy order.
    await page.goto(new URL("/explore#tests", base).href);
    await loaded(page, frame, "14 properties");
    if (mobile) await frame.locator("#navigation-toggle").click();
    const entities = await frame.locator('#tree-experimental-database [data-kind="entity"]').allTextContents();
    assert.deepEqual(entities.slice(-5), ["Tests", "Boundary Interfaces", "Measurement Devices", "Loading Histories", "Data"]);
    assert.equal((await frame.locator("#navigation").textContent()).includes("Measurement Device Types"), true);
    await frame.locator('#tree-experimental-database [data-kind="entity"]', { hasText: /^Measurement Devices$/ }).click();
    await loaded(page, frame, "8 properties");
    assert.equal(new URL(page.url()).hash, "#measurement-devices");
    if (mobile) assert.ok(await frame.locator("#navigation").isHidden());

    // Definition, metadata, notice and the eight authoritative common properties.
    assert.equal(await frame.locator("#page-title").textContent(), "Measurement Devices");
    assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental Database");
    assert.equal(await frame.locator("#description").textContent(), schema.metadata.description);
    const metadata = await frame.locator("#metadata").textContent();
    for (const value of ["Entity definition", "Version 1.0.0", "draft"]) assert.ok(metadata.includes(value), value);
    assert.equal(await frame.locator("#source-link").getAttribute("href"), sourceUrl);
    const notice = await frame.locator("#notice").textContent();
    for (const phrase of ["Draft for scientific inspection", "CIVITA-ADR-EDB-0022", "18 measurement device types",
      "five optional type-specific parameters", "never inferred", "formally accepted by the project leader (MD-T04)", "at most 0.001 (MD-09)", "not a formal release"]) {
      assert.ok(notice.replace(/\s+/g, " ").includes(phrase), phrase);
    }
    assert.deepEqual(await frame.locator("#entries > details.entry .entry-title").allTextContents(), properties);
    for (const key of properties) {
      const badges = await entry(frame, frame.locator("#entries"), key).locator(".identifier").allTextContents();
      assert.ok(badges.includes(schema.required.includes(key) ? "Required" : "Optional"), key + ": " + badges.join());
    }
    const identifier = entry(frame, frame.locator("#entries"), "measurement_device_id");
    await identifier.locator("> summary").click();
    await identifier.locator("> .entry-body").waitFor();
    assert.ok((await identifier.innerText()).includes("^DEV[0-9]{4}$"));
    const type = entry(frame, frame.locator("#entries"), "measurement_device_type");
    await type.locator("> summary").click();
    const reference = type.locator("a", { hasText: vocabularyPath }).first();
    await reference.waitFor();
    assert.equal(await reference.getAttribute("href"),
      "https://github.com/civita-network/civita-experimental-database-schema/blob/main/" + vocabularyPath);
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `measurement-devices-${width}`);
    assert.ok(view.requests.some(url => url === raw + "measurement_devices.schema.json"), "schema retrieved from GitHub main");

    const group = name => frame.locator("#resource-links .resource-link-group").filter({ hasText: name }).locator("button");
    assert.deepEqual(await group("Controlled vocabularies").allTextContents(), ["Measurement Device Types", "Units"]);
    assert.deepEqual(await group("Related entities").allTextContents(), ["Tests", "Loading Histories", "Data"]);

    // Measurement Device Types: every approved term, definition and schema definition, and the five parameters.
    await group("Controlled vocabularies").filter({ hasText: "Measurement Device Types" }).click();
    await loaded(page, frame, "18 terms");
    assert.equal(new URL(page.url()).hash, "#measurement_device_types");
    assert.equal(await frame.locator("#page-title").textContent(), "Measurement Device Types");
    assert.deepEqual(await frame.locator("#entries > details.entry .entry-title").allTextContents(), types);
    assert.match(await frame.locator("#source-link").getAttribute("href"), /\/blob\/[0-9a-f]{40}\//);
    for (const { term, definition } of vocabulary.entries) {
      const card = entry(frame, frame.locator("#entries"), term);
      await card.locator("> summary").click();
      const text = (await card.innerText()).replace(/\s+/g, " ");
      assert.ok(text.includes(definition.replace(/\s+/g, " ")), term);
      if (!parameters[term]) continue;
      await card.locator("details.nested-schema").first().waitFor({ timeout: 30000 });
      // Nested definitions render when opened: open each level until the parameter definition is shown.
      const [name, dimension, unit] = parameters[term];
      const expected = new RegExp(`${name}\\b.*Physical dimension ${dimension} Unit ${unit} Exclusive minimum 0`);
      let expanded = "";
      for (let attempt = 0; attempt < 20 && !expected.test(expanded); attempt++) {
        await card.evaluate(node => node.querySelectorAll("details:not([open])").forEach(d => { d.open = true; }));
        await page.waitForTimeout(150);
        expanded = (await card.innerText()).replace(/\s+/g, " ");
      }
      assert.match(expanded, expected, term);
    }
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `measurement-device-types-${width}`);

    // Direct links, reloads and history.
    await page.goto(new URL("/explore#measurement-devices", base).href);
    await loaded(page, frame, "8 properties");
    await page.reload();
    await loaded(page, frame, "8 properties");
    await page.goto(new URL("/explore#measurement_device_types", base).href);
    await loaded(page, frame, "18 terms");
    await page.goBack();
    await loaded(page, frame, "8 properties");
    assert.equal(new URL(page.url()).hash, "#measurement-devices");
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.failed.filter(url => !/\/_vercel\/|favicon/.test(url)), []);
    console.log("Measurement Devices entity passed at width", width);
    await page.close();
  }
  console.log(`Measurement Devices (${properties.length} properties, ${types.length} types, ` +
    `${Object.keys(parameters).length} parameter associations; schema ${schema.metadata.version} ${schema.metadata.status}) passed.`);
} finally {
  await browser.close();
}
