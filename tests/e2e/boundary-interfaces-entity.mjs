// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties are read from the authoritative Experimental Database JSON. The draft common Boundary Interfaces
// entity is public; the Boundary Interface Types vocabulary is not a public Browser resource until approved definitions
// exist and publication is authorized (CIVITA-ADR-EDB-0014, BI-17).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const fetchJson = async path => (await fetch(raw + path)).json();

const schema = await fetchJson("boundary_interfaces.schema.json");
const definition = "A Boundary Interface represents a physical interface through which interactions between an experimental " +
  "specimen and its external environment are established, controlled, or restricted during testing. It may involve a distinct " +
  "physical component, a surrounding medium, or a treated or exposed specimen surface. Its interface function does not provide measurements.";
const properties = Object.keys(schema.properties);
assert.deepEqual(properties, ["boundary_interface_id", "source_id", "test_id", "boundary_interface_type", "parameters",
  "supporting_files", "notes"]);
assert.ok(schema.metadata.description.startsWith(definition));
const vocabularyPath = schema.properties.boundary_interface_type["x-civita-vocabulary"];
const sourceUrl = "https://github.com/civita-network/civita-experimental-database-schema/blob/main/boundary_interfaces.schema.json";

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
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const view = await newPage(mobile
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);

    // Menu navigation from Tests to Boundary Interfaces among the Experimental Database entities.
    await page.goto(new URL("/explore#tests", base).href);
    await loaded(page, frame, "14 properties");
    if (mobile) await frame.locator("#navigation-toggle").click();
    // Boundary Interfaces follows Tests and precedes Loading Histories in hierarchy order (CIVITA-ADR-INF-0008,
    // CIVITA-ADR-EDB-0021); Measurement Devices, between them in the hierarchy, is not registered.
    const entities = await frame.locator('#tree-experimental-database [data-kind="entity"]').allTextContents();
    assert.deepEqual(entities.slice(-3), ["Tests", "Boundary Interfaces", "Loading Histories"]);
    for (const label of ["Boundary Interface Types", "Devices and Supports", "Thermal Boundary Conditions", "Hygral Boundary Conditions"]) {
      assert.equal(entities.includes(label), false, label);
    }
    const navigation = await frame.locator("#navigation").textContent();
    assert.equal(navigation.includes("Boundary Interface Types"), false);
    await frame.locator('#tree-experimental-database [data-kind="entity"]', { hasText: /^Boundary Interfaces$/ }).click();
    await loaded(page, frame, "7 properties");
    assert.equal(new URL(page.url()).hash, "#boundary-interfaces");
    if (mobile) assert.ok(await frame.locator("#navigation").isHidden());

    // Definition, metadata, notice and the seven authoritative common properties.
    assert.equal(await frame.locator("#page-title").textContent(), "Boundary Interfaces");
    assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental Database");
    assert.equal(await frame.locator("#description").textContent(), schema.metadata.description);
    const metadata = await frame.locator("#metadata").textContent();
    for (const value of ["Entity definition", "Version " + schema.metadata.version, schema.metadata.status]) assert.ok(metadata.includes(value), value);
    assert.equal(schema.metadata.version, "1.0.0");
    assert.equal(schema.metadata.status, "draft");
    assert.equal(await frame.locator("#source-link").getAttribute("href"), sourceUrl);
    assert.ok(await frame.locator("#notice").isVisible());
    const notice = await frame.locator("#notice").textContent();
    for (const phrase of ["Draft for scientific inspection", "CIVITA-ADR-EDB-0014", "common infrastructure is implemented",
      "Individual boundary interface types are not yet available", "no Boundary Interface record can be accepted",
      "ingestion is not available", "published separately after its scientific approval", "not a formal release"]) {
      assert.ok(notice.includes(phrase), phrase);
    }
    assert.deepEqual(await frame.locator("#entries > details.entry .entry-title").allTextContents(), properties);
    for (const key of properties) {
      const badges = await entry(frame, frame.locator("#entries"), key).locator(".identifier").allTextContents();
      assert.ok(badges.includes(schema.required.includes(key) ? "Required" : "Optional"), key + ": " + badges.join());
    }
    for (const [key, pattern] of [["boundary_interface_id", "^BIN[0-9]{4}$"], ["test_id", "^TST[0-9]{4}$"]]) {
      const card = entry(frame, frame.locator("#entries"), key);
      await card.locator("> summary").click();
      await card.locator("> .entry-body").waitFor();
      assert.ok((await card.innerText()).includes(pattern), key);
    }
    assert.match(await entry(frame, frame.locator("#entries"), "parameters").textContent(), /Type-specific geometrical and physical parameters/);

    // The vocabulary reference links to the authoritative repository file, not to a Browser resource.
    const type = entry(frame, frame.locator("#entries"), "boundary_interface_type");
    await type.locator("> summary").click();
    const reference = type.locator("a", { hasText: vocabularyPath });
    await reference.waitFor();
    assert.equal(await reference.getAttribute("href"),
      "https://github.com/civita-network/civita-experimental-database-schema/blob/main/" + vocabularyPath);
    assert.equal(await type.locator(".linked-terms").count(), 0);
    assert.equal(/synthetic|platen|bearing_pad|moisture_sealing/i.test(await frame.locator("main").textContent()), false);
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `boundary-interfaces-${width}`);
    assert.ok(view.requests.some(url => url === raw + "boundary_interfaces.schema.json"), "schema retrieved from GitHub main");

    // Related entities contain only published resources; history returns to Boundary Interfaces.
    const related = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
    assert.equal(/Controlled vocabularies|Boundary Interface Types/.test(await frame.locator("#resource-links").textContent()), false);
    assert.deepEqual(await related.locator("button").allTextContents(), ["Tests"]);
    await related.getByRole("button", { name: "Tests", exact: true }).click();
    await loaded(page, frame, "14 properties");
    assert.equal(new URL(page.url()).hash, "#tests");
    await page.goBack();
    await loaded(page, frame, "7 properties");
    assert.equal(new URL(page.url()).hash, "#boundary-interfaces");
    await page.goForward();
    await loaded(page, frame, "14 properties");
    await page.goBack();
    await loaded(page, frame, "7 properties");

    // Direct links: Boundary Interfaces resolves; the unpublished vocabulary falls back like any unknown resource, to
    // the Overview (CIVITA-ADR-INF-0007).
    await page.goto(new URL("/explore#boundary_interface_types", base).href);
    await frame.locator("#landing").waitFor({ timeout: 30000 });
    assert.equal(await frame.locator("#page-title").textContent(), "CIVITA Browser");
    await page.goto(new URL("/explore#boundary-interfaces", base).href);
    await loaded(page, frame, "7 properties");
    assert.equal(await frame.locator("#page-title").textContent(), "Boundary Interfaces");

    // Other Experimental Database resources still load.
    for (const [hash, pattern] of [["specimens", /properties$/], ["geometries", /properties$/], ["structural_form_types", /terms$/]]) {
      await page.goto(new URL("/explore#" + hash, base).href);
      await loaded(page, frame, pattern);
    }
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.failed.filter(url => !/\/_vercel\/|favicon/.test(url)), []);
    console.log("Boundary Interfaces entity passed at width", width);
    await page.close();
  }
  console.log(`Boundary Interfaces (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}; ` +
    "Boundary Interface Types unpublished) passed.");
} finally {
  await browser.close();
}
