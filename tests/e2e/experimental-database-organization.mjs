// Run against a production build or the public Website with Playwright and Chromium.
// CIVITA-ADR-INF-0008 (BR-ORG-01 to BR-ORG-12): entity-centered Experimental Database organization in the embedded Browser.
// The entity order and the vocabulary associations are read from the authoritative database_hierarchy.json and entity
// schemas on GitHub main. It checks the Overview section, the navigation, the Database Hierarchy page, entity pages, every
// published resource fragment, deep links to vocabularies, reloads, Back and Forward, unknown and unpublished fragments,
// and desktop and narrow layouts.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const raw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const commitApi = "https://api.github.com/repos/civita-network/civita-schema/commits/main";
const pinnedRevision = process.env.CIVITA_TEST_SCHEMA_REVISION;
const expectedBrowserRevision = process.env.CIVITA_TEST_BROWSER_REVISION;
const fetchJson = async path => {
  const response = await fetch(raw + path);
  assert.ok(response.ok, path + " HTTP " + response.status);
  return response.json();
};

// Published resources before the reorganization (Browser 2e361c4), Test Types and the conditioning vocabularies; every one is
// reachable at its fragment.
const published = {
  "geometry-library": "Geometry Library", "reinforcement-library": "Reinforcement Library",
  "bar-designations": "Bar Designations", "geometry-standards": "Geometry Standards",
  // CIVITA-ADR-0017: the CIVITA-wide Units Library.
  "units": "Units",
  // Task 08.10: the CIVITA-wide Physical Quantities Library.
  "physical-quantities": "Physical Quantities",
  "experimental-database": "Experimental Database",
  "literature-sources": "Literature Sources", "source-types": "Literature Source Types", "keywords": "Keywords",
  "material-batches": "Material Batches", "materials_class": "Material Classes", "cement_types": "Cement Types",
  "fly_ash_classes": "Fly Ash Classes", "aggregate_types": "Aggregate Types", "superplasticizer_types": "Superplasticizer Types",
  "water_reducer_types": "Water Reducer Types", "air_entrainment_types": "Air Entrainment Types",
  "rheology_modifier_types": "Rheology Modifier Types", "hydration_accelerator_types": "Hydration Accelerator Types",
  "fiber_types": "Fiber Types", "geometries": "Geometries", "reinforcement-layouts": "Reinforcement Layouts",
  "reinforcement-materials": "Reinforcement Materials", "reinforcement_material_types": "Reinforcement Material Types",
  "reinforcement-components": "Reinforcement Components", "printing-variables": "Printing Variables",
  "specimens": "Specimens", "structural_form_types": "Structural Form Types", "tests": "Tests",
  "boundary-interfaces": "Boundary Interfaces",
  // Published with its first approved definition (CIVITA-ADR-EDB-0015).
  "test_types": "Test Types",
  // Published with their approved terms (CIVITA-ADR-EDB-0016).
  "conditioning_types": "Conditioning Types", "conditioning_purposes": "Conditioning Purposes",
  // The Loading Histories entity and its twelve vocabularies (CIVITA-ADR-EDB-0021).
  "loading-histories": "Loading Histories", "loading_categories": "Loading Categories", "loading_quantities": "Loading Quantities",
  "condition_bases": "Condition Bases", "loading_history_qualifiers": "Loading History Qualifiers", "environmental_media": "Environmental Media",
  "chemical_species": "Chemical Species", "pressure_references": "Pressure References", "boundary_interface_roles": "Boundary Interface Roles",
  "control_modes": "Control Modes", "control_transformations": "Control Transformations", "termination_criterion_types": "Termination Criterion Types",
  "temporal_parametrizations": "Temporal Parametrizations",
  // Published with its first approved type, the platen (CIVITA-ADR-EDB-0018, BI-T07).
  "boundary_interface_types": "Boundary Interface Types",
  // The Measurement Devices entity and its vocabulary (CIVITA-ADR-EDB-0022).
  "measurement-devices": "Measurement Devices", "measurement_device_types": "Measurement Device Types",
  // The Data entity and its seven vocabularies (CIVITA-ADR-EDB-0023).
  "data": "Data", "source_presentation_types": "Source Presentation Types", "extraction_methods": "Extraction Methods",
  "quantity_origins": "Quantity Origins", "data_column_types": "Data Column Types", "statistical_descriptors": "Statistical Descriptors",
  "data_column_roles": "Data Column Roles", "data_storage_types": "Data Storage Types",
};
const unpublished = ["test_types_library", "curing_conditions", "unknown-resource"];
const physicalQuantitiesOnMain = (await fetch("https://raw.githubusercontent.com/civita-network/civita-schema/main/libraries/" +
  "physical_quantities/physical_quantities.json")).ok;

// BR-ORG-12: the root entity, then the children array of database_hierarchy.json.
const hierarchy = await fetchJson("database_hierarchy.json");
const root = hierarchy.source_association.source_entity;
const order = [root, ...hierarchy.database_hierarchy[root].children];
const entityLabels = {
  literature_sources: "Literature Sources", keywords: "Keywords", material_batches: "Material Batches", geometries: "Geometries",
  reinforcement_layouts: "Reinforcement Layouts", reinforcement_materials: "Reinforcement Materials",
  reinforcement_components: "Reinforcement Components", printing_variables: "Printing Variables", specimens: "Specimens",
  tests: "Tests", boundary_interfaces: "Boundary Interfaces",
  measurement_devices: "Measurement Devices", loading_histories: "Loading Histories", data: "Data",
};
const entities = order.filter(key => entityLabels[key]);
assert.equal(entities.length, Object.keys(entityLabels).length);

// BR-ORG-04, BR-ORG-08: the published vocabularies referenced by each schema, in schema order.
// Vocabulary file name → Browser label of the published Experimental Database vocabularies.
const vocabularyIds = Object.fromEntries(["source-types", "materials_class", "cement_types", "fly_ash_classes", "aggregate_types",
  "superplasticizer_types", "water_reducer_types", "air_entrainment_types", "rheology_modifier_types",
  "hydration_accelerator_types", "fiber_types", "reinforcement_material_types", "structural_form_types", "test_types",
  "conditioning_types", "conditioning_purposes", ...Object.keys(published).filter(id => /^[a-z_]+$/.test(id) &&
    ["loading_categories", "loading_quantities", "condition_bases", "loading_history_qualifiers", "environmental_media",
      "chemical_species", "pressure_references", "boundary_interface_roles", "control_modes", "control_transformations",
      "termination_criterion_types", "temporal_parametrizations", "boundary_interface_types",
      "measurement_device_types", "source_presentation_types", "extraction_methods", "quantity_origins", "data_column_types",
      "statistical_descriptors", "data_column_roles", "data_storage_types"].includes(id))]
  .map(id => [id === "source-types" ? "source_types" : id, published[id]]));
function references(value, found = []) {
  if (Array.isArray(value)) value.forEach(item => references(item, found));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key === "x-civita-vocabulary" && typeof item === "string") { if (!found.includes(item)) found.push(item); }
      else references(item, found);
    }
  }
  return found;
}
const associations = {};
for (const key of entities) {
  const schema = await fetchJson(key + ".schema.json");
  associations[key] = references(schema).map(path => vocabularyIds[path.split("/").at(-1).replace(/\.json$/, "")]).filter(Boolean);
}
assert.deepEqual(Object.values(associations).flat().sort(), Object.values(vocabularyIds).sort(), "every published vocabulary has an entity");

const snapshot = await (await fetch(new URL("/civita-browser/index.html", base))).text();
const revision = snapshot.match(/Generated by scripts\/sync-civita-browser\.mjs from civita-network\/civita-browser@([a-f0-9]{40})\./)?.[1];
assert.ok(revision, "snapshot records a full Browser commit SHA");
if (expectedBrowserRevision) assert.equal(revision, expectedBrowserRevision);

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
  page.on("requestfailed", request => failed.push(request.url() + " " + request.failure()?.errorText));
  page.on("response", response => {
    if (response.status() >= 400) failed.push(response.url() + " HTTP " + response.status());
  });
  return { page, errors, failed };
}

const frameOf = page => page.frameLocator('iframe[title="CIVITA scientific resources"]');
const innerFrame = page => page.frames().find(candidate => candidate.url().includes("/civita-browser/"));
const screenshot = (page, name) => process.env.CIVITA_TEST_SCREENSHOTS &&
  page.screenshot({ path: resolve(process.env.CIVITA_TEST_SCREENSHOTS, name + ".png"), fullPage: true });
const hashOf = page => new URL(page.url()).hash;

async function shown(page, frame, id) {
  await innerFrame(page).waitForFunction(target => selected?.id === target && !request &&
    document.querySelector("#spinner").hidden, id, { timeout: 30000 });
  assert.equal(await frame.locator("#status-box.error").count(), 0, await frame.locator("#status-message").textContent());
  if (id === "overview") {
    await frame.locator("#landing").waitFor({ state: "visible", timeout: 30000 });
    assert.equal(await frame.locator("#page-title").textContent(), "CIVITA Browser");
  } else {
    assert.equal(await frame.locator("#page-title").textContent(), published[id]);
    await frame.locator(id === "experimental-database" ? "#overview" : "#catalog").waitFor({ state: "visible", timeout: 30000 });
  }
}

async function noOverflow(page, frame) {
  assert.ok(await frame.locator("html").evaluate(root => root.scrollWidth <= root.clientWidth));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

try {
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const view = await newPage(mobile
      ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 1000 } });
    const { page } = view;
    const frame = frameOf(page);
    const openNavigation = async () => {
      if (mobile && await frame.locator("#navigation").isHidden()) await frame.locator("#navigation-toggle").click();
    };

    // The Overview remains the default landing page. Its Experimental Database section opens the Database Hierarchy and
    // lists the entities in hierarchy order, each with its associated vocabularies.
    await page.goto(new URL("/explore", base).href);
    await shown(page, frame, "overview");
    const section = frame.locator("#landing article.landing-section").filter({ has: frame.locator("> h3", { hasText: /^Experimental Database$/ }) });
    assert.equal(await section.locator("dt").count(), 0, "no resource-type categories");
    const items = section.locator(".landing-entities > li");
    assert.deepEqual(await items.locator("> button").allTextContents(), entities.map(key => entityLabels[key]));
    for (const [index, key] of entities.entries()) {
      assert.deepEqual(await items.nth(index).locator(".landing-links button").allTextContents(), associations[key], key);
    }
    await noOverflow(page, frame);
    await screenshot(page, `edb-overview-${width}`);
    await section.locator(".landing-hierarchy button", { hasText: "Database hierarchy" }).click();
    await shown(page, frame, "experimental-database");
    assert.equal(hashOf(page), "#experimental-database");
    assert.ok(await frame.locator("#hierarchy-image").isVisible());
    await page.goBack();
    await shown(page, frame, "overview");

    // Navigation: entities in hierarchy order without Libraries, Controlled Vocabularies or Entities categories.
    await openNavigation();
    const tree = frame.locator("#tree-experimental-database");
    if (await tree.isHidden()) await frame.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').click();
    assert.deepEqual(await tree.locator('[data-kind="entity"]').allTextContents(), entities.map(key => entityLabels[key]));
    assert.equal(await tree.locator("details, summary").count(), 0);
    for (const key of entities) {
      const id = Object.keys(published).find(candidate => published[candidate] === entityLabels[key]);
      assert.equal(await frame.locator("#tree-" + id).count(), associations[key].length ? 1 : 0, key);
    }
    // Global Resources keeps its resources, with Units (CIVITA-ADR-0017) and Physical Quantities (Task 08.10) under Controlled Vocabularies.
    const global = await frame.locator("#navigation > details.nav-group").first().evaluate(group =>
      [...group.querySelectorAll(":scope > .tree-children > details")].map(category =>
        [category.querySelector("summary").textContent, [...category.querySelectorAll(".resource")].map(node => node.textContent)]));
    assert.deepEqual(global, [["Libraries", ["Geometry Library", "Reinforcement Library"]],
      ["Controlled Vocabularies", ["Bar Designations", "Geometry Standards", "Units", "Physical Quantities"]]]);
    await frame.locator('button.tree-toggle[aria-controls="tree-material-batches"]').click();
    await noOverflow(page, frame);
    await screenshot(page, `edb-navigation-${width}`);
    await tree.locator('[data-kind="entity"]', { hasText: /^Material Batches$/ }).click();
    await shown(page, frame, "material-batches");
    assert.equal(hashOf(page), "#material-batches");
    if (mobile) assert.ok(await frame.locator("#navigation").isHidden());

    // Entity page: associated vocabularies resolve to their single canonical resource, with history.
    const group = frame.locator("#resource-links .resource-link-group").filter({ hasText: "Controlled vocabularies" });
    assert.deepEqual(await group.locator("button").allTextContents(), associations.material_batches);
    await screenshot(page, `edb-material-batches-${width}`);
    await group.getByRole("button", { name: "Cement Types", exact: true }).click();
    await shown(page, frame, "cement_types");
    assert.equal(hashOf(page), "#cement_types");
    assert.equal(await frame.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseMaterial Batches");
    assert.equal(await frame.locator("#source-link").getAttribute("href"),
      "https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/cement_types.json");
    await page.goBack();
    await shown(page, frame, "material-batches");
    await page.goForward();
    await shown(page, frame, "cement_types");

    // A vocabulary deep link reveals the vocabulary beneath its entity, and survives a reload.
    await page.goto(new URL("/explore#structural_form_types", base).href);
    await shown(page, frame, "structural_form_types");
    await page.reload();
    await shown(page, frame, "structural_form_types");
    await openNavigation();
    const current = frame.locator('#navigation button[aria-current="page"]');
    assert.equal(await current.textContent(), "Structural Form Types");
    assert.ok(await current.isVisible(), "deep-linked vocabulary revealed beneath Specimens");
    assert.equal(await frame.locator("#tree-specimens").locator('button[aria-current="page"]').count(), 1);
    await noOverflow(page, frame);

    // Unknown and unpublished fragments fall back to the Overview.
    for (const hash of unpublished) {
      await page.goto(new URL("/explore#" + hash, base).href);
      await shown(page, frame, "overview");
    }

    // Every previously published resource remains accessible at its fragment (desktop pass).
    if (!mobile) {
      for (const id of Object.keys(published)) {
        // The Physical Quantities Library (Task 08.10) is loaded once it exists on civita-schema main.
        if (id === "physical-quantities" && !physicalQuantitiesOnMain) continue;
        await page.goto(new URL("/explore#" + id, base).href);
        await shown(page, frame, id);
        assert.equal(hashOf(page), "#" + id);
      }
      for (const id of ["tests", "boundary-interfaces"]) {
        await page.goto(new URL("/explore#" + id, base).href);
        await shown(page, frame, id);
        assert.ok(await frame.locator("#notice").isVisible(), id + " draft notice");
      }
    }
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.failed.filter(url => !/\/_vercel\/|favicon/.test(url)), []);
    console.log("Experimental Database organization passed at width", width);
    await page.close();
  }
  console.log(`Experimental Database organization (${entities.length} entities, ${Object.keys(vocabularyIds).length} vocabularies; ` +
    `snapshot civita-browser@${revision}) passed.`);
} finally {
  await browser.close();
}
