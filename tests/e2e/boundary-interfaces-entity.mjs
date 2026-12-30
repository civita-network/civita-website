// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties are read from the authoritative Experimental Database JSON. The draft common Boundary Interfaces
// entity is public, and the Boundary Interface Types vocabulary is published from its first approved type, the platen
// (CIVITA-ADR-EDB-0014 BI-17, CIVITA-ADR-EDB-0018 BI-T07), with its definition, companion documentation and adopted
// illustration under the BI-F13 companion-reference convention.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
const typesVocabulary = await fetchJson(vocabularyPath);
const approvedTypes = typesVocabulary.entries.map(({ term }) => term);
assert.ok(approvedTypes.includes("platen"));
// The accepted platen SVG (BI-T02 closure; BI-T07).
const ACCEPTED_PLATEN_SVG = "e0b6e871ce401c375b7f41178aa86b9b60429f009b63d418269316f0cc6d7152";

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
    // Boundary Interfaces follows Tests and precedes Measurement Devices and Loading Histories in hierarchy order
    // (CIVITA-ADR-INF-0008, CIVITA-ADR-EDB-0021, CIVITA-ADR-EDB-0022).
    const entities = await frame.locator('#tree-experimental-database [data-kind="entity"]').allTextContents();
    assert.deepEqual(entities.slice(-5), ["Tests", "Boundary Interfaces", "Measurement Devices", "Loading Histories", "Data"]);
    for (const label of ["Boundary Interface Types", "Devices and Supports", "Thermal Boundary Conditions", "Hygral Boundary Conditions"]) {
      assert.equal(entities.includes(label), false, label);
    }
    // Boundary Interface Types is listed as a vocabulary of its entity.
    const navigation = await frame.locator("#navigation").textContent();
    assert.equal(navigation.includes("Boundary Interface Types"), true);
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
    for (const phrase of ["Draft for scientific inspection", "CIVITA-ADR-EDB-0014", "approved and implemented",
      "only scientifically approved boundary interface types are admissible", "platen", "CIVITA-ADR-EDB-0018",
      "ingestion are not yet available", "not a formal release"]) {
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

    // The vocabulary reference links to the authoritative repository file.
    const type = entry(frame, frame.locator("#entries"), "boundary_interface_type");
    await type.locator("> summary").click();
    const reference = type.locator("a", { hasText: vocabularyPath }).first();
    await reference.waitFor();
    assert.equal(await reference.getAttribute("href"),
      "https://github.com/civita-network/civita-experimental-database-schema/blob/main/" + vocabularyPath);
    assert.equal(/synthetic|bearing_pad|moisture_sealing|candidate_pending_adoption/i.test(await frame.locator("main").textContent()), false);
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `boundary-interfaces-${width}`);
    assert.ok(view.requests.some(url => url === raw + "boundary_interfaces.schema.json"), "schema retrieved from GitHub main");

    // Related entities contain only published resources; Boundary Interface Types is a controlled vocabulary of the entity;
    // history returns to Boundary Interfaces.
    const related = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
    const vocabularies = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Controlled vocabularies" });
    assert.deepEqual(await vocabularies.locator("button").allTextContents(), ["Boundary Interface Types"]);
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

    // Boundary Interface Types by direct link: the approved types, the platen definition, companion documentation and
    // adopted illustration with the accepted caption, all at one resolved commit.
    await page.goto(new URL("/explore#boundary_interface_types", base).href);
    await loaded(page, frame, approvedTypes.length === 1 ? "1 term" : approvedTypes.length + " terms");
    assert.equal(await frame.locator("#page-title").textContent(), "Boundary Interface Types");
    assert.deepEqual(await frame.locator("#entries > details.entry .entry-title").allTextContents(), approvedTypes);
    const commit = (await frame.locator("#source-link").getAttribute("href")).match(/\/blob\/([0-9a-f]{40})\//)?.[1];
    assert.ok(commit, "vocabulary read at a resolved commit");
    const platen = entry(frame, frame.locator("#entries"), "platen");
    await platen.locator("> summary").click();
    const companions = platen.locator(".entry-field").filter({ has: frame.locator("h3", { hasText: /^Companion documentation/ }) });
    const documentation = companions.locator("a", { hasText: /platen\.md$/ });
    await documentation.waitFor({ timeout: 30000 });
    assert.equal(await documentation.getAttribute("href"), "https://github.com/civita-network/civita-experimental-database-schema/blob/" +
      commit + "/concrete-experimental-database-vocab/boundary_interface_types/platen/platen.md");
    const image = companions.locator(".figure-panel img");
    await image.waitFor({ state: "attached", timeout: 30000 });
    const svgUrl = await image.getAttribute("src");
    assert.equal(svgUrl, "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/" + commit +
      "/boundary-interface-figures/generated/platen.svg");
    await image.evaluate(node => node.complete || new Promise(done => node.addEventListener("load", done, { once: true })));
    assert.ok(await image.evaluate(node => node.naturalWidth > 0), "the platen SVG renders");
    const svg = Buffer.from(await (await fetch(svgUrl)).arrayBuffer());
    assert.equal(createHash("sha256").update(svg).digest("hex"), ACCEPTED_PLATEN_SVG);
    const caption = companions.locator("figcaption .figure-caption-text");
    assert.deepEqual(await caption.locator("strong").allTextContents(), ["c", "n"]);
    assert.deepEqual(await caption.locator("sub").allTextContents(), ["x", "y", "z"]);
    assert.equal(/`|\*\*|<sub>/.test(await caption.textContent()), false);
    const platenDefinition = platen.locator(".entry-field").filter({ has: frame.locator("h3", { hasText: /^Definition$/ }) });
    await platenDefinition.locator("details.nested-schema").first().waitFor({ timeout: 30000 });
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `boundary-interface-types-${width}`);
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
    "Boundary Interface Types: " + approvedTypes.join(", ") + ") passed.");
} finally {
  await browser.close();
}
