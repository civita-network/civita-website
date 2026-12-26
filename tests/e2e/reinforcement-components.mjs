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
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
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
  // Entities follow the Experimental Database hierarchy (CIVITA-ADR-INF-0008).
  const entities = await frame.locator('#tree-experimental-database [data-kind="entity"]').allTextContents();
  const start = entities.indexOf("Reinforcement Layouts");
  assert.deepEqual(entities.slice(start, start + 3), [
    "Reinforcement Layouts", "Reinforcement Materials", "Reinforcement Components"
  ]);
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

  const layouts = new URL("/explore#reinforcement-layouts", base).href;
  const layoutSchema = await (await fetch(schemaUrl.replace("components", "layouts"))).json();
  await page.goto(layouts);
  await loaded(page, frame, "5 properties");
  assert.equal(await frame.locator("#page-title").textContent(), "Reinforcement Layouts");
  assert.equal(await frame.locator("#description").textContent(), layoutSchema.description);
  assert.match(await frame.locator("#metadata").textContent(), /Version 1\.0\.0.*draft/i);
  assert.equal(await frame.locator("#source-link").getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/reinforcement_layouts.schema.json");
  assert.deepEqual(await frame.locator("#entries .entry-title").allTextContents(), Object.keys(layoutSchema.properties));
  for (const [key, field] of Object.entries(layoutSchema.properties)) {
    const entry = frame.locator("#entries details.entry").filter({ hasText: key });
    const badges = await entry.locator(".identifier").allTextContents();
    assert.ok(badges.includes(key === "notes" ? "Optional" : "Required"), key);
    assert.ok(badges.includes(field.type), key);
    await entry.locator("> summary").click();
    await entry.locator("> .entry-body").waitFor();
    if (field.pattern) assert.ok((await entry.innerText()).includes(field.pattern));
    if (key === "reinforcement_component_ids") {
      await entry.locator(".nested-schema summary").click();
      const text = await entry.innerText();
      assert.match(text, /Min Items\s+1/);
      assert.match(text, /Unique Items\s+true/);
      assert.match(text, /Items\s+Type\s+string/);
      assert.ok(text.includes("^REF[0-9]{4}$"));
    }
  }
  if (!await frame.locator("#conventions-content").isVisible()) await frame.locator("#conventions > summary").click();
  assert.match(await frame.locator("#conventions-content").innerText(), /Additional Properties\s+false/);
  for (const name of ["Reinforcement Components", "Geometries"]) {
    await frame.locator("#resource-links").getByRole("button", { name, exact: true }).click();
    await frame.locator("#page-title").filter({ hasText: name }).waitFor();
    await loaded(page, frame, /properties/);
    await page.goBack();
    await loaded(page, frame, "5 properties");
    assert.equal(new URL(page.url()).hash, "#reinforcement-layouts");
  }
  await page.reload();
  await loaded(page, frame, "5 properties");
  assert.deepEqual(errors, []);

  // Narrow screens keep the page within the viewport.
  const narrow = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await narrow.page.goto(new URL("/explore#reinforcement-components", base).href);
  await loaded(narrow.page, frameOf(narrow.page), countText);
  const overflow = await narrow.page.frames().find(candidate => candidate.url().includes("/civita-browser/"))
    .evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, "horizontal overflow " + overflow);
  await narrow.page.goto(layouts);
  const mobile = frameOf(narrow.page);
  await loaded(narrow.page, mobile, "5 properties");
  await mobile.getByText("reinforcement_component_ids", { exact: true }).click();
  await mobile.locator("#entries .nested-schema summary").click();
  assert.ok(await mobile.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
  assert.deepEqual(narrow.errors, []);
  console.log("Reinforcement Layouts passed.");
  const specimen = await (await fetch(schemaUrl.replace("reinforcement_components", "specimens"))).json();
  for (const width of [1440, 390]) {
    const view = await newPage({ viewport: { width, height: 900 } });
    const panel = frameOf(view.page);
    await view.page.goto(new URL("/explore#specimens", base).href);
    await loaded(view.page, panel, "9 properties");
    assert.equal(await panel.locator("#page-title").textContent(), "Specimens");
    assert.equal(await panel.locator("#description").textContent(), specimen.description);
    assert.match(await panel.locator("#metadata").textContent(), /Version 1\.0\.0.*draft/i);
    assert.equal(await panel.locator("#navigation .resource[aria-current=page]").textContent(), "Specimens");
    assert.deepEqual(await panel.locator("#entries .entry-title").allTextContents(), Object.keys(specimen.properties));
    for (const [key, field] of Object.entries(specimen.properties)) {
      const row = panel.locator("#entries details.entry").filter({ has: panel.getByText(key, { exact: true }) });
      const badge = specimen.required.includes(key) ? "Required" : key === "printing_id" ? "Conditional" : "Optional";
      assert.ok((await row.locator(".identifier").allTextContents()).includes(badge), key);
      await row.locator("> summary").click();
      await row.locator("> .entry-body").waitFor();
      const text = await row.innerText();
      assert.ok(text.includes(field.description), key);
      if (field.pattern) assert.ok(text.includes(field.pattern));
      if (key === "manufacturing_method") assert.match(text, /cast[\s\S]*printed/);
      if (key === "printing_id") assert.match(text, /Required for printed specimens and prohibited for cast specimens/);
      if (key === "structural_form_type") {
        await row.locator(".linked-terms summary").click();
        await row.getByText("9 terms", { exact: true }).waitFor();
        for (const term of "arch beam column foundation joint shell slab tie wall".split(" "))
          assert.ok((await row.innerText()).includes(term));
      }
      assert.ok(await panel.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
    }
    for (const name of ["Material Batches", "Geometries", "Reinforcement Layouts", "Printing Variables"]) {
      await panel.locator("#resource-links").getByRole("button", { name, exact: true }).click();
      await panel.locator("#page-title").filter({ hasText: name }).waitFor();
      await loaded(view.page, panel, /properties/);
      await view.page.goBack();
      await loaded(view.page, panel, "9 properties");
    }
    assert.deepEqual(view.errors, []);
    console.log("Specimens passed at width", width);
    await view.page.close();
  }
  console.log(`Reinforcement Components (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}) passed.`);
} finally {
  await browser.close();
}
