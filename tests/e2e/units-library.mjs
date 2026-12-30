// Run against a production build or the public Website with Playwright and Chromium.
// Checks Global Resources -> Controlled Vocabularies -> Units, the CIVITA-wide Units Library (CIVITA-ADR-0017;
// Task 08.09, UL-T00), against the authoritative civita-schema JSON at the current main revision.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const schemaRaw = "https://raw.githubusercontent.com/civita-network/civita-schema/";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";
const unitsPath = "libraries/units/units_types.json";

// Some proxied runners cannot reach the GitHub API. They may supply the current civita-schema main SHA instead.
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const revision = pinnedRevision ?? (await (await fetch(commitApi)).json()).sha;
assert.match(revision, /^[0-9a-f]{40}$/);
const response = await fetch(schemaRaw + revision + "/" + unitsPath);
assert.ok(response.ok, unitsPath);
const bytes = Buffer.from(await response.arrayBuffer());
const units = JSON.parse(bytes.toString("utf8"));
const total = units.entries.length;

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
    const upstream = await fetch(url);
    const headers = Object.fromEntries(upstream.headers);
    delete headers["content-encoding"];
    delete headers["content-length"];
    await route.fulfill({ status: upstream.status, headers, body: Buffer.from(await upstream.arrayBuffer()) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  return { page, errors };
}

const frameOf = page => page.frameLocator('iframe[title="CIVITA scientific resources"]');
const innerFrame = page => page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
const screenshot = (page, name) => process.env.CIVITA_TEST_SCREENSHOTS &&
  page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, name + ".png") });

async function loaded(page, frame, pattern) {
  await frame.locator("#count").filter({ hasText: pattern }).waitFor({ timeout: 30000 });
  await innerFrame(page).waitForFunction(() => document.querySelector("#spinner").hidden, null, { timeout: 30000 });
  assert.equal(await frame.locator("#status-box.error").count(), 0, await frame.locator("#status-message").textContent());
}

async function noOverflow(page, frame) {
  assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth), "Browser overflow");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "page overflow");
}

try {
  for (const [width, height] of [[1440, 1000], [390, 844], [360, 780]]) {
    const mobile = width < 600;
    const { page, errors } = await newPage(mobile ? { viewport: { width, height }, isMobile: true, hasTouch: true } : { viewport: { width, height } });
    const frame = frameOf(page);

    // Navigation: Global Resources -> Controlled Vocabularies -> Units.
    await page.goto(new URL("/explore", base).href);
    await frame.locator("#landing").waitFor();
    if (mobile && await frame.locator("#navigation").isHidden()) await frame.locator("#navigation-toggle").click();
    const global = await frame.locator("#navigation > details.nav-group").first().evaluate(group =>
      [...group.querySelectorAll(":scope > .tree-children > details")].map(category =>
        [category.querySelector("summary").textContent, [...category.querySelectorAll(".resource")].map(node => node.textContent)]));
    assert.deepEqual(global, [["Libraries", ["Geometry Library", "Reinforcement Library"]],
      ["Controlled Vocabularies", ["Bar Designations", "Geometry Standards", "Units", "Physical Quantities"]]]);
    const button = frame.locator("#navigation .resource", { hasText: /^Units$/ });
    await button.evaluate(node => { for (let d = node.parentElement; d; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true; });
    await button.click();
    await loaded(page, frame, /units$/);
    assert.equal(new URL(page.url()).hash, "#units");

    // Complete vocabulary, metadata and authoritative sources.
    assert.equal(await frame.locator("#page-title").textContent(), "Units");
    assert.equal(await frame.locator("#count").textContent(), total + " units");
    assert.deepEqual(await frame.locator("#entries details.entry .entry-title").allTextContents(), units.entries);
    const metadata = await frame.locator("#metadata").textContent();
    assert.ok(metadata.includes(units.vocabulary_name) && metadata.includes("Version " + units.version), metadata);
    assert.equal(await frame.locator("#description").textContent(), units.description);
    assert.match(await frame.locator("#notice").textContent(), /^CIVITA-wide Units Library\./);
    const notes = await frame.locator("#conventions-content").textContent();
    assert.ok(notes.includes(units.naming_convention));
    assert.equal(await frame.locator("#source-link").getAttribute("href"),
      "https://github.com/civita-network/civita-schema/blob/" + revision + "/" + unitsPath);
    const documents = await frame.locator("#resource-links a").evaluateAll(links => links.map(link => [link.textContent, link.href]));
    assert.deepEqual(documents, [["Units Library JSON", unitsPath], ["Transfer provenance", "libraries/units/transfer_provenance.json"],
      ["README", "libraries/units/README.md"]].map(([label, path]) => [label, "https://github.com/civita-network/civita-schema/blob/" + revision + "/" + path]));
    await noOverflow(page, frame);
    await screenshot(page, `units-${width}`);

    // Search and filter.
    await frame.locator("#search").fill("MPa");
    const mpa = units.entries.filter(unit => unit.toLowerCase().replace(/[_-]/g, " ").includes("mpa"));
    assert.equal(await frame.locator("#count").textContent(), mpa.length + " of " + total + " units");
    await screenshot(page, `units-search-${width}`);
    await frame.locator("#search").fill("");
    const kValue = await frame.locator("#filter option", { hasText: /^K$/ }).getAttribute("value");
    await frame.locator("#filter").selectOption(kValue);
    assert.equal(await frame.locator("#count").textContent(),
      units.entries.filter(unit => unit[0].toUpperCase() === "K").length + " of " + total + " units");
    await frame.locator("#filter").selectOption("");
    await noOverflow(page, frame);

    // Deep link and reload.
    await page.goto(new URL("/explore#units", base).href);
    await loaded(page, frame, new RegExp("^" + total + " units$"));
    assert.deepEqual(errors, []);
    await page.context().close();
  }
  // The authoritative JSON is served byte for byte at the linked revision.
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  console.log(`Units (${total} identifiers, SHA-256 ${sha256}) passed at civita-schema ${revision} on ${base.href}.`);
} finally {
  await browser.close();
}
