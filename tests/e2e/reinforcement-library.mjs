// Run against a production build or the public Website with Playwright and Chromium.
// Expected entries, figures, and vocabulary terms are read from the authoritative civita-schema JSON.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const schemaRaw = "https://raw.githubusercontent.com/civita-network/civita-schema/";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";

// Some proxied runners cannot reach the GitHub API. They may supply the current civita-schema main SHA instead.
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const revision = pinnedRevision ?? (await (await fetch(commitApi)).json()).sha;
assert.match(revision, /^[0-9a-f]{40}$/);

async function json(path) {
  const response = await fetch(schemaRaw + revision + "/" + path);
  assert.ok(response.ok, path);
  return response.json();
}

const library = await json("libraries/reinforcements/reinforcement_library.json");
const vocabulary = await json("libraries/reinforcements/bar_designations.json");
const parametrizations = Object.values(library.reinforcements);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function newPage(options) {
  const context = await browser.newContext(options);
  await context.route(url => url.protocol === "https:", async route => {
    const url = route.request().url();
    if (pinnedRevision && url.startsWith(commitApi)) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sha: pinnedRevision }) });
    }
    // Allow the runner's HTTP proxy to transport requests when Chromium cannot use it.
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
  page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, name + ".png") });

async function loaded(page, frame, pattern) {
  await frame.locator("#count").filter({ hasText: pattern }).waitFor({ timeout: 30000 });
  const inner = page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
  await inner.waitForFunction(() => document.querySelector("#spinner").hidden, null, { timeout: 30000 });
  assert.equal(await frame.locator("#status-box.error").count(), 0, await frame.locator("#status-message").textContent());
}

try {
  const { page, errors } = await newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(new URL("/explore#reinforcement-library", base).href);
  const frame = frameOf(page);
  await loaded(page, frame, /parametrizations/);

  // Overview metadata and authoritative documents.
  assert.equal(await frame.locator("#page-title").textContent(), "Reinforcement Library");
  assert.equal(await frame.locator("#navigation .resource[aria-current=page]").textContent(), "Reinforcement Library");
  const metadata = await frame.locator("#metadata").textContent();
  for (const value of [library.metadata.id, library.metadata.version, library.metadata.status]) assert.ok(metadata.includes(value), value);
  assert.equal(await frame.locator("#description").textContent(), library.metadata.description);
  const documents = await frame.locator("#resource-links a").evaluateAll(links => links.map(link => link.href));
  assert.ok(documents.length >= 5);
  for (const href of documents) assert.ok(href.startsWith("https://github.com/civita-network/civita-schema/blob/" + revision + "/libraries/reinforcements/"), href);
  assert.match(await frame.locator("#source-link").getAttribute("href"), new RegExp(revision));
  assert.equal(await frame.locator("#count").textContent(), parametrizations.length + " parametrizations");
  assert.deepEqual(await frame.locator("#entries .entry-title").allTextContents(), parametrizations.map(entry => entry.display_name));
  await screenshot(page, "reinforcement-overview");

  // Every parametrization, parameter, and figure.
  for (const parametrization of parametrizations) {
    const entry = frame.locator("#entries > details.entry").filter({ has: frame.locator(".entry-title", { hasText: parametrization.display_name }) });
    await entry.locator("> summary").click();
    const body = entry.locator("> .entry-body");
    // The entry body is rendered by the asynchronous toggle event.
    await body.locator(".parameter-heading").first().waitFor();
    assert.deepEqual(await body.locator(".parameter-heading .entry-title").allTextContents(), parametrization.parameters.map(({ name }) => name));
    // Deeply nested parameter constraints stay inside the entry and keep readable value cells.
    const constraintLayout = await body.evaluate(entryBody => {
      const right = entryBody.getBoundingClientRect().right;
      const values = [...entryBody.querySelectorAll(".field-list dd")].filter(dd => dd.offsetParent);
      return {
        overflowing: [...entryBody.querySelectorAll("*")].filter(node => node.getBoundingClientRect().right > right + 1).length,
        narrowest: Math.min(...values.map(dd => dd.getBoundingClientRect().width)),
      };
    });
    assert.equal(constraintLayout.overflowing, 0, parametrization.display_name + " content overflows its entry");
    assert.ok(constraintLayout.narrowest >= 64, parametrization.display_name + " has a value cell " + constraintLayout.narrowest + " px wide");
    const figures = Object.values(parametrization.reference_system.figures);
    const tabs = body.locator('[role="tab"]');
    assert.equal(await tabs.count(), figures.length > 1 ? figures.length : 0);
    for (const [index, figure] of figures.entries()) {
      if (figures.length > 1) await tabs.nth(index).click();
      const panel = body.locator("figure.figure-panel").nth(index);
      assert.equal(await panel.locator("figcaption strong").textContent(), figure.title);
      const image = panel.locator("img");
      await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await image.elementHandle(), { timeout: 30000 });
      assert.equal(await image.getAttribute("src"), schemaRaw + revision + "/" + figure.path);
      const ratio = await image.evaluate(img => [img.naturalWidth / img.naturalHeight, img.clientWidth / img.clientHeight]);
      assert.ok(Math.abs(ratio[0] - ratio[1]) < 0.02, "aspect ratio of " + figure.path);
      const links = await panel.locator(".figure-links > a").evaluateAll(anchors => anchors.map(anchor => anchor.href));
      for (const path of [figure.path, figure.pdf_path, figure.source_path]) {
        assert.ok(links.includes("https://github.com/civita-network/civita-schema/blob/" + revision + "/" + path), path);
      }
    }
    assert.equal(new URL(page.url()).hash, "#reinforcement-library");
    if (figures.length > 1) {
      await tabs.nth(0).focus();
      await page.keyboard.press("End");
      assert.equal(await tabs.nth(figures.length - 1).getAttribute("aria-selected"), "true");
    }
    await body.locator("figure.figure-panel:not([hidden]) .figure-button").click();
    await frame.locator("#viewer").waitFor();
    await page.keyboard.press("Escape");
    await frame.locator("#viewer").waitFor({ state: "hidden" });
    await entry.locator("> summary").click();
  }

  // Bar Designations vocabulary, deep links, and history.
  await frame.locator("#resource-links").getByRole("button", { name: "Bar Designations" }).click();
  await loaded(page, frame, /terms/);
  assert.equal(new URL(page.url()).hash, "#bar-designations");
  assert.equal(await frame.locator("#count").textContent(), Object.keys(vocabulary.entries).length + " terms");
  assert.ok((await frame.locator("#metadata").textContent()).includes(vocabulary.metadata.id));
  assert.equal(await frame.locator("#entries > details.entry-group").count(), new Set(Object.values(vocabulary.entries).map(({ source_id }) => source_id)).size);
  const [key, term] = Object.entries(vocabulary.entries)[0];
  const first = frame.locator("#entries details.entry").first();
  assert.equal(await first.locator(".entry-title").textContent(), term.designation);
  const badges = await first.locator(".identifier").allTextContents();
  assert.ok(badges.includes(key));
  assert.ok(badges.includes(term.bar_nominal_diameter + " " + vocabulary.units.bar_nominal_diameter));
  assert.ok(badges.includes(term.bar_nominal_area + " " + vocabulary.units.bar_nominal_area));
  await screenshot(page, "bar-designations");
  await page.goBack();
  await loaded(page, frame, /parametrizations/);

  // Existing resources remain available.
  await page.goto(new URL("/explore#geometry-library", base).href);
  await loaded(page, frame, /geometry types/);
  await page.goto(new URL("/explore#experimental-database", base).href);
  await frame.locator("#overview").waitFor();
  await page.waitForFunction(() => document.querySelector("iframe").contentDocument.querySelector("#hierarchy-image")?.naturalWidth > 0);
  assert.ok(await frame.locator("#navigation .planned").count() > 0);
  assert.equal(await frame.locator("#navigation .planned").filter({ hasText: "Model Benchmarking" }).evaluate(node => node.tagName), "SPAN");
  assert.deepEqual(errors, []);

  // Narrow screens keep the page within the viewport.
  const narrow = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await narrow.page.goto(new URL("/explore#reinforcement-library", base).href);
  const narrowFrame = frameOf(narrow.page);
  await loaded(narrow.page, narrowFrame, /parametrizations/);
  const stirrup = narrowFrame.locator("#entries > details.entry").nth(1);
  await stirrup.locator("> summary").click();
  await narrow.page.waitForFunction(() => [...document.querySelector("iframe").contentDocument
    .querySelectorAll(".figure-panel:not([hidden]) img")].some(img => img.naturalWidth > 0));
  const overflow = await narrow.page.frames().find(candidate => candidate.url().includes("/civita-browser/"))
    .evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, "horizontal overflow " + overflow);
  await screenshot(narrow.page, "reinforcement-narrow");
  assert.deepEqual(narrow.errors, []);
  console.log(`Reinforcement Library (${parametrizations.length} parametrizations, ` +
    `${parametrizations.reduce((sum, entry) => sum + Object.keys(entry.reference_system.figures).length, 0)} figures) ` +
    `and Bar Designations (${Object.keys(vocabulary.entries).length} terms) passed at civita-schema ${revision}.`);
} finally {
  await browser.close();
}
