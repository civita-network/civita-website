// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties and units are read from the authoritative Experimental Database JSON. Test Types and Conditioning
// Types are not public Browser resources until approved and authorized (CIVITA-ADR-EDB-0012 publication clarification).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const fetchJson = async path => (await fetch(raw + path)).json();

const schema = await fetchJson("tests.schema.json");
const unpublished = [["test_types", "Test Types"], ["conditioning_types", "Conditioning Types"]];
const properties = Object.keys(schema.properties);
const stage = schema.properties.conditioning_history.items.properties;
assert.equal(properties.length, 14);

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
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));
  return { page, errors };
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
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const view = await newPage(mobile
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);

    // Menu navigation from Specimens to Tests.
    await page.goto(new URL("/explore#specimens", base).href);
    await loaded(page, frame, /properties/);
    if (mobile) await frame.locator("#navigation-toggle").click();
    // Entities follow the Experimental Database hierarchy (CIVITA-ADR-INF-0008).
    const entities = await frame.locator('#tree-experimental-database [data-kind="entity"]').allTextContents();
    const start = entities.indexOf("Specimens");
    assert.deepEqual(entities.slice(start, start + 2), ["Specimens", "Tests"]);
    for (const legacy of ["Test Types Library", "Curing Conditions", "Observed Mechanisms"]) assert.equal(entities.includes(legacy), false);
    const navigation = await frame.locator("#navigation").textContent();
    for (const [, label] of unpublished) assert.equal(navigation.includes(label), false, label);
    await frame.locator('#tree-experimental-database [data-kind="entity"]', { hasText: /^Tests$/ }).click();
    await loaded(page, frame, "14 properties");
    assert.equal(new URL(page.url()).hash, "#tests");

    // Metadata, notice and the 14 authoritative properties.
    assert.equal(await frame.locator("#page-title").textContent(), "Tests");
    const metadata = await frame.locator("#metadata").textContent();
    for (const value of ["Entity definition", "Version " + schema.metadata.version, schema.metadata.status]) assert.ok(metadata.includes(value), value);
    assert.equal(await frame.locator("#description").textContent(), schema.metadata.description);
    const notice = await frame.locator("#notice").textContent();
    assert.ok(await frame.locator("#notice").isVisible());
    for (const phrase of ["approved", "progressive scientific development", "ingestion is not available",
      "published separately after their scientific approval", "not a formal release"]) {
      assert.ok(notice.includes(phrase), phrase);
    }
    assert.deepEqual(await frame.locator("#entries > details.entry .entry-title").allTextContents(), properties);
    for (const key of properties) {
      const badges = await entry(frame, frame.locator("#entries"), key).locator(".identifier").allTextContents();
      const expected = schema.required.includes(key) ? "Required"
        : Object.values(schema.dependentRequired).flat().includes(key) ? "Conditional" : "Optional";
      assert.ok(badges.includes(expected), key + ": " + badges.join());
      const unit = schema.properties[key]["x-civita-unit"];
      if (unit) assert.ok(badges.includes(unit), key);
    }

    // The vocabulary reference links to the authoritative repository file, not to a Browser resource.
    const testType = entry(frame, frame.locator("#entries"), "test_type");
    await testType.locator("> summary").click();
    const reference = testType.locator("a", { hasText: schema.properties.test_type["x-civita-vocabulary"] });
    await reference.waitFor();
    assert.match(await reference.getAttribute("href"), /^https:\/\/github\.com\/civita-network\/civita-experimental-database-schema\/blob\//);
    assert.equal(await testType.locator(".linked-terms").count(), 0);

    // Nested conditioning stages with units and constraints.
    const history = entry(frame, frame.locator("#entries"), "conditioning_history");
    await history.locator("> summary").click();
    const items = history.locator("> .entry-body > details.nested-schema").filter({ hasText: "Items" });
    await items.locator("> summary").click();
    const nested = items.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
    await nested.locator("> summary").click();
    assert.deepEqual(await nested.locator("> details.entry .entry-title").allTextContents(), Object.keys(stage));
    for (const [key, definition] of Object.entries(stage)) {
      const badges = await entry(frame, nested, key).locator(".identifier").allTextContents();
      if (definition["x-civita-unit"]) assert.ok(badges.includes(definition["x-civita-unit"]), key);
    }
    const humidity = entry(frame, nested, "relative_humidity_percent");
    await humidity.locator("> summary").click();
    await humidity.locator("> .entry-body").waitFor();
    assert.match(await humidity.innerText(), /Maximum\s*100/);
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    await screenshot(page, `tests-entity-${width}`);

    // Related entities contain only published resources; no vocabulary group is shown for the unpublished vocabularies.
    const related = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
    assert.equal(/Controlled vocabularies|Test Types|Conditioning Types/.test(await frame.locator("#resource-links").textContent()), false);
    assert.deepEqual(await related.locator("button").allTextContents(), ["Specimens"]);
    await related.getByRole("button", { name: "Specimens", exact: true }).click();
    await loaded(page, frame, /properties/);
    assert.equal(new URL(page.url()).hash, "#specimens");
    await page.goBack();
    await loaded(page, frame, "14 properties");

    // Direct links: Tests resolves; previous vocabulary links fall back like any unknown resource, to the Overview
    // (CIVITA-ADR-INF-0007).
    for (const [hash] of unpublished) {
      await page.goto(new URL("/explore#" + hash, base).href);
      await frame.locator("#landing").waitFor({ timeout: 30000 });
      assert.equal(await frame.locator("#page-title").textContent(), "CIVITA Browser");
      assert.equal(await frame.locator("#entries details.entry").filter({ hasText: /^(Test|Conditioning) Types$/ }).count(), 0);
      await screenshot(page, `${hash}-${width}`);
    }
    await page.goto(new URL("/explore#tests", base).href);
    await loaded(page, frame, "14 properties");
    assert.deepEqual(view.errors, []);
    console.log("Tests entity passed at width", width);
    await page.close();
  }
  console.log(`Tests (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}; ` +
    "Test Types and Conditioning Types unpublished) passed.");
} finally {
  await browser.close();
}
