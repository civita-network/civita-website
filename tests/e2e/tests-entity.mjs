// Run against a production build or the public Website with Playwright and Chromium.
// Expected properties, units, test types and standards are read from the authoritative Experimental Database JSON. Test
// Types is published with its approved definitions (CIVITA-ADR-EDB-0015, CIVITA-ADR-EDB-0020); Conditioning Types and Conditioning
// Purposes are published with their approved terms (CIVITA-ADR-EDB-0016).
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
const testTypes = (await fetchJson("concrete-experimental-database-vocab/test_types.json")).entries;
const conditioningTypes = await fetchJson("concrete-experimental-database-vocab/conditioning_types.json");
const conditioningPurposes = (await fetchJson("concrete-experimental-database-vocab/conditioning_purposes.json")).entries;
assert.ok(testTypes.length >= 1);
assert.equal(conditioningTypes.entries.length, 5);
assert.equal(conditioningPurposes.length, 9);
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
    assert.equal(navigation.includes("Boundary Interface Types"), false);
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
    for (const phrase of ["approved", "progressive scientific development", "unconfined_compression (CIVITA-ADR-EDB-0015)",
      "splitting_tension (CIVITA-ADR-EDB-0020)", "validated locally against the schema", "experimental record ingestion are not yet available",
      "Conditioning Types and Conditioning Purposes vocabularies", "(CIVITA-ADR-EDB-0016) are approved and published",
      "not a formal release"]) {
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

    // The vocabulary reference links to the authoritative repository file and lists the approved test types.
    const testType = entry(frame, frame.locator("#entries"), "test_type");
    await testType.locator("> summary").click();
    const reference = testType.locator("a", { hasText: schema.properties.test_type["x-civita-vocabulary"] });
    await reference.waitFor();
    assert.match(await reference.getAttribute("href"), /^https:\/\/github\.com\/civita-network\/civita-experimental-database-schema\/blob\//);
    assert.equal((await testType.textContent()).includes("no value is admissible"), false);
    const terms = testType.locator(".linked-terms");
    await terms.locator("> summary").click();
    await terms.locator("li").first().waitFor();
    assert.deepEqual(await terms.locator("li").allTextContents(), testTypes.map(({ term }) => term));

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

    // Related entities contain only published resources; the vocabularies follow the schema references.
    const related = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
    const vocabularies = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Controlled vocabularies" });
    assert.deepEqual(await vocabularies.locator("button").allTextContents(), ["Test Types", "Conditioning Types", "Conditioning Purposes"]);
    assert.deepEqual(await related.locator("button").allTextContents(), ["Specimens"]);
    await related.getByRole("button", { name: "Specimens", exact: true }).click();
    await loaded(page, frame, /properties/);
    assert.equal(new URL(page.url()).hash, "#specimens");
    await page.goBack();
    await loaded(page, frame, "14 properties");

    // Test Types: reached from the Tests page and directly, with definitions, aliases, standards, documentation and
    // illustration read from GitHub (CIVITA-ADR-EDB-0015).
    await vocabularies.getByRole("button", { name: "Test Types", exact: true }).click();
    await loaded(page, frame, /terms?$/);
    assert.equal(new URL(page.url()).hash, "#test_types");
    for (const direct of [false, true]) {
      if (direct) {
        await page.goto(new URL("/explore#test_types", base).href);
        await page.reload();
        await loaded(page, frame, /terms?$/);
      }
      assert.equal(await frame.locator("#page-title").textContent(), "Test Types");
      assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseTests");
      assert.equal(await frame.locator("#count").textContent(), testTypes.length + (testTypes.length === 1 ? " term" : " terms"));
    }
    for (const approved of testTypes) {
      const card = entry(frame, frame.locator("#entries"), approved.term);
      assert.ok((await card.locator("> summary").textContent()).includes(approved.definition), approved.term);
      await card.locator("> summary").click();
      const body = card.locator("> .entry-body");
      const aliases = await body.locator(".entry-field").filter({ has: frame.locator("h3", { hasText: /^Aliases$/ }) }).textContent();
      for (const { alias, ambiguous } of approved.aliases) {
        assert.ok(aliases.includes(alias) && aliases.includes("Ambiguous") && aliases.includes(String(ambiguous)), alias);
      }
      const definition = body.locator(".entry-field").filter({ has: frame.locator("h3", { hasText: /^Definition$/ }) });
      await definition.locator("h3", { hasText: "Applicable standards" }).waitFor({ timeout: 30000 });
      const target = approved.schema.split("#")[1].slice(1).split("/").reduce((node, part) => node[part], schema);
      const standards = await definition.locator(".entry-field").filter({ hasText: "Applicable standards" }).textContent();
      for (const designation of target.properties.test_standard.enum) {
        // A title is shown where the catalogue records one; AS 1012.10 has none (CIVITA-ADR-EDB-0020).
        const { status, title } = schema["x-civita-test-standards"][designation];
        for (const text of [designation, status, title].filter(text => text !== undefined)) {
          assert.ok(standards.includes(text), designation + " " + text);
        }
      }
      assert.ok(!standards.includes("undefined"), approved.term);
      const documentation = body.locator(".entry-field").filter({ has: frame.locator("h3", { hasText: /^Scientific documentation$/ }) });
      const links = await documentation.locator("a").evaluateAll(nodes => nodes.map(node => node.href));
      assert.ok(links.includes("https://github.com/civita-network/civita-documentation/blob/main/main.pdf"), links.join());
      const image = documentation.locator("img");
      await image.evaluate(node => node.complete && node.naturalWidth > 0 ||
        new Promise((done, fail) => { node.onload = done; node.onerror = fail; }));
      // The authoritative illustration is read from test-figures/ of the schema (Test Figure Design Standard, T-03).
      assert.equal(await image.getAttribute("src"), raw + "test-figures/generated/" + approved.term + ".svg");
      assert.ok(links.includes("https://github.com/civita-network/civita-experimental-database-schema/blob/main/test-figures/tikz/" +
        approved.term + ".tex"), links.join());
      assert.ok(await image.evaluate(node => node.naturalWidth > 0));
    }
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    await screenshot(page, `test-types-${width}`);

    // Conditioning Types and Conditioning Purposes (CIVITA-ADR-EDB-0016): reached from the Tests page and directly.
    await page.goto(new URL("/explore#tests", base).href);
    await loaded(page, frame, "14 properties");
    await vocabularies.getByRole("button", { name: "Conditioning Types", exact: true }).click();
    await loaded(page, frame, /terms?$/);
    assert.equal(new URL(page.url()).hash, "#conditioning_types");
    for (const direct of [false, true]) {
      if (direct) {
        await page.goto(new URL("/explore#conditioning_types", base).href);
        await page.reload();
        await loaded(page, frame, /terms?$/);
      }
      assert.equal(await frame.locator("#page-title").textContent(), "Conditioning Types");
      assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseTests");
      assert.equal(await frame.locator("#count").textContent(), "5 terms");
    }
    assert.deepEqual(await frame.locator("#entries details.entry .entry-title").allTextContents(),
      conditioningTypes.entries.map(({ display_name }) => display_name));
    for (const item of conditioningTypes.entries) {
      const card = entry(frame, frame.locator("#entries"), item.display_name);
      assert.ok((await card.locator("> summary").textContent()).includes(item.definition), item.term);
      await card.locator("> summary").click();
      const text = await card.locator("> .entry-body").textContent();
      for (const { alias } of item.aliases) assert.ok(text.includes(alias), item.term + " " + alias);
      for (const parameter of item.parameters) {
        assert.ok(text.includes(parameter.name), parameter.name);
        for (const value of parameter.values ?? []) assert.ok(text.includes(value.value), value.value);
      }
      for (const purpose of item.typical_purposes) assert.ok(text.includes(purpose), item.term + " " + purpose);
      for (const standard of item.applicable_standards) assert.ok(text.includes(standard), item.term + " " + standard);
    }
    const notes = await frame.locator("#conventions-content").textContent();
    for (const designation of Object.keys(conditioningTypes.conditioning_standards)) assert.ok(notes.includes(designation), designation);
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    await screenshot(page, `conditioning-types-${width}`);

    await page.goto(new URL("/explore#conditioning_purposes", base).href);
    await page.reload();
    await loaded(page, frame, /terms?$/);
    assert.equal(await frame.locator("#page-title").textContent(), "Conditioning Purposes");
    assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseTests");
    assert.equal(await frame.locator("#count").textContent(), "9 terms");
    assert.deepEqual(await frame.locator("#entries details.entry .entry-title").allTextContents(),
      conditioningPurposes.map(({ display_name }) => display_name));
    for (const item of conditioningPurposes) {
      assert.ok((await entry(frame, frame.locator("#entries"), item.display_name).locator("> summary").textContent()).includes(item.definition), item.term);
    }
    assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    await screenshot(page, `conditioning-purposes-${width}`);

    // An unregistered vocabulary link falls back like any unknown resource, to the Overview (CIVITA-ADR-INF-0007).
    await page.goto(new URL("/explore#boundary_interface_types", base).href);
    await frame.locator("#landing").waitFor({ timeout: 30000 });
    assert.equal(await frame.locator("#page-title").textContent(), "CIVITA Browser");
    await page.goto(new URL("/explore#tests", base).href);
    await loaded(page, frame, "14 properties");
    assert.deepEqual(view.errors, []);
    console.log("Tests entity passed at width", width);
    await page.close();
  }
  console.log(`Tests (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}; ` +
    `${testTypes.length} published test type(s); ${conditioningTypes.entries.length} conditioning types; ` +
    `${conditioningPurposes.length} conditioning purposes) passed.`);
} finally {
  await browser.close();
}
