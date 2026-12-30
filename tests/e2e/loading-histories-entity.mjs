// Run against a production build or the public Website with Playwright and Chromium.
// The Loading Histories entity, its twelve controlled vocabularies and the interactive illustration of the nine temporal
// parametrizations, and the representative synthetic records of the entity page (CIVITA-ADR-EDB-0021; corrective
// conventions LH-R05, LH-R07a and LH-R08 of LH-T08.1; marker ownership LH-R09.11 and terminal tolerance LH-R15 of LH-T08.7). Expected properties and terms are read from the authoritative Experimental
// Database JSON. The illustration must import the schema repository's temporal module at a resolved commit.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const fetchJson = async path => (await fetch(raw + path)).json();
const temporalModule = /^https:\/\/raw\.githubusercontent\.com\/civita-network\/civita-experimental-database-schema\/[0-9a-f]{40}\/tools\/loading_histories\/temporal\.mjs$/;

const schema = await fetchJson("loading_histories.schema.json");
const properties = Object.keys(schema.properties);
const vocabularies = ["loading_categories", "loading_quantities", "condition_bases", "loading_history_qualifiers",
  "environmental_media", "chemical_species", "pressure_references", "boundary_interface_roles", "control_modes",
  "control_transformations", "termination_criterion_types", "temporal_parametrizations"];
const terms = Object.fromEntries(await Promise.all(vocabularies.map(async id =>
  [id, (await fetchJson("concrete-experimental-database-vocab/" + id + ".json")).entries.map(({ term }) => term)])));
assert.equal(terms.temporal_parametrizations.length, 9);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function newPage(options) {
  const context = await browser.newContext(options);
  const failed = [];
  await context.route(url => url.protocol === "https:", async route => {
    if (process.env.CIVITA_TEST_USE_FETCH_PROXY !== "1") return route.continue();
    const response = await fetch(route.request().url());
    const headers = Object.fromEntries(response.headers);
    delete headers["content-encoding"];
    delete headers["content-length"];
    await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(request.url()));
  page.on("requestfailed", request => failed.push(request.url() + " " + request.failure()?.errorText));
  page.on("response", response => { if (response.status() >= 400) failed.push(response.url() + " HTTP " + response.status()); });
  return { page, errors, requests, failed };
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

async function illustration(frame, term) {
  const card = frame.locator("#entries details.entry").filter({
    has: frame.locator(".identifier", { hasText: new RegExp("^" + term + "$") })
  }).first();
  await card.locator("> summary").click();
  const preview = card.locator(".temporal-preview");
  await preview.locator('p[role="status"]').filter({ hasNotText: /^Evaluating/ }).waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await preview.locator(".temporal-message.error").count(), 0, term);
  return preview;
}

async function noOverflow(page) {
  const inner = page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
  const overflow = await inner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, "horizontal overflow " + overflow);
}

try {
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const view = await newPage(mobile
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);

    // Entity page: draft notice, properties, the twelve vocabularies and related entities.
    await page.goto(new URL("/explore#loading-histories", base).href);
    await loaded(page, frame, new RegExp("^" + properties.length + " properties"));
    assert.equal(await frame.locator("#page-title").textContent(), "Loading Histories");
    assert.match(await frame.locator("#notice").textContent(), /CIVITA-ADR-EDB-0021[\s\S]*not a formal release/);
    const group = name => frame.locator("#resource-links .resource-link-group").filter({ hasText: name }).locator("button");
    const labels = await group("Controlled vocabularies").allTextContents();
    assert.equal(labels.length, 13);
    assert.equal(labels.at(-1), "Units");
    assert.deepEqual(await group("Related entities").allTextContents(), ["Tests", "Boundary Interfaces", "Measurement Devices"]);
    // Representative synthetic records: a force preload and a feedback-loop CMOD target are drawn in separate panels.
    await frame.locator("#examples > summary").click();
    const exampleStatus = frame.locator('#examples p[role="status"]');
    await frame.locator("#examples select").selectOption("feedback_flexure");
    await exampleStatus.filter({ hasText: /never joined/ }).waitFor({ timeout: 30000 });
    assert.deepEqual(await frame.locator("#examples svg text[data-label]").allTextContents(), ["Loading quantity (direct control): force [kN]",
      "Control target (feedback_loop control): crack_mouth_opening_displacement [mm]"]);
    // Conservative evaluation (LH-R07a): the event-dependent CMOD stage shows its initial point only, with the note.
    assert.equal(await frame.locator("#examples svg").nth(1).locator("polyline").count(), 0);
    assert.match(await exampleStatus.textContent(), /actual stage duration is not established; only the initial value is shown/);
    // Mixed-control repeated sequence (LH-R08): each constituent in the panel of its own effective quantity.
    await frame.locator("#examples select").selectOption("sequence_mixed_control");
    await exampleStatus.filter({ hasText: /never joined/ }).waitFor({ timeout: 30000 });
    assert.deepEqual(await frame.locator("#examples svg text[data-label]").allTextContents(), ["Loading quantity (direct control): force [N]",
      "Control target (feedback_loop control): crack_mouth_opening_displacement [mm]"]);
    // Repetition boundaries (LH-R05): one panel; the excluded observation at 2 s and the left limit at 4 s are open markers.
    await frame.locator("#examples select").selectOption("sequence_boundaries");
    await exampleStatus.filter({ hasNotText: /Evaluating|never joined/ }).waitFor({ timeout: 30000 });
    assert.equal(await frame.locator("#examples svg").count(), 1);
    assert.equal(await frame.locator('#examples svg circle[data-marker="open"]').count(), 2);
    assert.equal(await frame.locator('#examples svg circle[data-marker="filled"]').count(), 2);
    // The longest example label keeps the panel within the viewport.
    const right = await frame.locator("#examples .temporal-preview select").evaluate(node => node.getBoundingClientRect().right);
    assert.ok(right <= width, "examples select right edge " + right + " px at " + width + " px");
    await noOverflow(page);
    await screenshot(page, `loading-histories-${width}`);

    // Every vocabulary lists every authoritative term at its fragment.
    for (const id of vocabularies) {
      await page.goto(new URL("/explore#" + id, base).href);
      await loaded(page, frame, terms[id].length + " terms");
    }

    // Interactive illustration of each parametrization, evaluated with the temporal module at the vocabulary commit.
    await page.goto(new URL("/explore#temporal_parametrizations", base).href);
    await loaded(page, frame, "9 terms");
    for (const term of terms.temporal_parametrizations) {
      const preview = await illustration(frame, term);
      const drawn = await preview.locator("svg").evaluate(svg => svg.querySelectorAll("polyline, rect[data-band], circle").length);
      assert.ok(drawn > 0, term);
    }
    const imports = view.requests.filter(url => url.endsWith("/tools/loading_histories/temporal.mjs"));
    assert.equal(imports.length, 1);
    assert.match(imports[0], temporalModule);
    // Two million cycles are drawn as an envelope; zooming in resolves the individual cycles.
    const sinusoid = frame.locator("#entries details.entry").filter({ has: frame.locator(".identifier", { hasText: /^sinusoidal$/ }) }).first()
      .locator(".temporal-preview");
    assert.equal(await sinusoid.locator("svg rect[data-band]").count(), 1);
    await sinusoid.locator("input").nth(0).fill("0");
    await sinusoid.locator("input").nth(1).fill("1");
    await sinusoid.getByRole("button", { name: "Draw" }).click();
    await sinusoid.locator('p[role="status"]', { hasText: "Stage 1: cycles in view 5." }).waitFor({ timeout: 10000 });
    assert.equal(await sinusoid.locator("svg polyline").count(), 1);
    // Governing and overridden markers (LH-F25, LH-R09.11): at an interstage boundary the incoming value is filled and the
    // overridden outgoing endpoint is open.
    const markers = async () => sinusoid.locator("svg").evaluate(svg => Object.fromEntries(["filled", "open"].map(kind =>
      [kind, [...svg.querySelectorAll('circle[data-marker="' + kind + '"]')].map(c => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))])])));
    const near = (list, x) => list.filter(([cx]) => Math.abs(cx - x) < 0.5);
    await sinusoid.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "constant", begin_time: 0, end_time: 1, parameters: { value: 1 } },
      { type: "constant", begin_time: 1, end_time: 2, parameters: { value: 3 } }] }));
    await sinusoid.locator("input").nth(0).fill("0");
    await sinusoid.locator("input").nth(1).fill("2");
    await sinusoid.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction(node => node.querySelectorAll("svg polyline").length === 2, await sinusoid.elementHandle());
    const boundary = await markers();
    const middle = (Math.min(...boundary.filled.map(([x]) => x)) + Math.max(...boundary.filled.map(([x]) => x))) / 2;
    assert.equal(near(boundary.filled, middle).length, 1, "one filled marker at the shared boundary " + JSON.stringify(boundary));
    assert.equal(near(boundary.open, middle).length, 1, "the overridden outgoing endpoint is open " + JSON.stringify(boundary));
    assert.ok(near(boundary.filled, middle)[0][1] < near(boundary.open, middle)[0][1], "the incoming 3 kN is filled above the open 1 kN");
    // Terminal-coordinate tolerance (LH-R15): a repeated sequence with period 0.7 s and three repetitions (derived end
    // 2.0999999999999996 s) followed by a stage beginning at 2.1 s; the incoming stage governs the equivalent coordinate.
    await sinusoid.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "repeated_sequence", begin_time: 0,
      parameters: { period: 0.7, number_of_cycles: 3, sequence: [{ type: "linear", begin_time: 0, end_time: 0.35, parameters: { initial_value: 0, rate: 2 } },
        { type: "constant", begin_time: 0.35, end_time: 0.7, parameters: { value: 5 } }] } },
      { type: "constant", begin_time: 2.1, end_time: 3, parameters: { value: 8 } }] }));
    await sinusoid.locator("input").nth(1).fill("3");
    await sinusoid.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction(node => node.querySelectorAll("svg polyline").length === 7, await sinusoid.elementHandle());
    const switchX = await sinusoid.locator("svg polyline").nth(6).evaluate(line => Number(line.getAttribute("points").trim().split(" ")[0].split(",")[0]));
    const terminal = await markers();
    assert.equal(near(terminal.filled, switchX).length, 1, "the incoming stage governs 2.1 s " + JSON.stringify(terminal));
    assert.equal(near(terminal.open, switchX).length, 1, "the sequence terminal value is overridden " + JSON.stringify(terminal));
    assert.equal(await sinusoid.locator(".temporal-message.error").count(), 0);
    await noOverflow(page);
    await screenshot(page, `temporal-parametrizations-${width}`);

    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.failed.filter(url => !/\/_vercel\/|favicon/.test(url)), []);
    console.log("Loading Histories passed at width", width);
    await page.close();
  }
  console.log(`Loading Histories (${properties.length} properties, schema ${schema.metadata.version} ${schema.metadata.status}; ` +
    `${vocabularies.length} vocabularies; ${terms.temporal_parametrizations.length} temporal parametrizations) passed.`);
} finally {
  await browser.close();
}
