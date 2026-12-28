// Run against a production build or the public Website with Playwright and Chromium.
// BI-F19 (CIVITA-ADR-EDB-0018): the Scientific Development Guidelines and the Independent Audit Checklist are reached
// from the Boundary Interface Types page through a dialog presented like the Geometry and Test Skill dialogs. The
// published content is compared with the authoritative GitHub documents, references and licensing are checked, the
// action is confined to that page, and the desktop and narrow layouts are verified.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {
  boundaryInterfaceResources, rawUrl, renderResource, resourceRevision,
} from "../../scripts/boundary-interface-resources.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = new URL(process.env.CIVITA_TEST_WEBSITE_URL ?? "http://127.0.0.1:3000");
const repository = "https://github.com/civita-network/civita-experimental-database-schema";
const screenshots = process.env.CIVITA_TEST_SCREENSHOTS;
const sha256 = text => createHash("sha256").update(text).digest("hex");

// The pinned documents match their checksums and the current authoritative GitHub main.
const expected = await Promise.all(boundaryInterfaceResources.map(async resource => {
  const [pinned, current] = await Promise.all([rawUrl(resource.file), rawUrl(resource.file, "main")].map(async url => {
    const response = await fetch(url);
    assert.ok(response.ok, url);
    return response.text();
  }));
  assert.equal(sha256(pinned), resource.sha256, resource.file);
  assert.equal(current, pinned, `${resource.file}: published revision differs from GitHub main`);
  return { ...resource, ...renderResource(pinned) };
}));

// Every reference into the public schema repository names a file that exists at the pinned revision. The file is
// requested through raw.githubusercontent.com, which serves the same repository path as the github.com blob page.
const repositoryLinks = [...new Set(expected.flatMap(({ references }) => references.map(({ href }) => href.split("#")[0]))
  .filter(href => href.startsWith(repository + "/")))];
assert.ok(repositoryLinks.length >= 9);
for (const href of repositoryLinks) {
  const prefix = `${repository}/blob/${resourceRevision}/`;
  assert.ok(href.startsWith(prefix), href);
  const response = await fetch(rawUrl(href.slice(prefix.length)), { method: "HEAD" });
  assert.ok(response.ok, `${href}: HTTP ${response.status}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  if (process.env.CIVITA_TEST_USE_FETCH_PROXY === "1") {
    await page.context().route(url => url.protocol === "https:", async route => {
      // Where the GitHub API is unavailable, CIVITA_TEST_RESOLVE_COMMITS=1 resolves the Browser's current-main lookups
      // with git, so the page still reads the actual current commit.
      const commit = /^https:\/\/api\.github\.com\/repos\/civita-network\/([\w.-]+)\/commits\/main$/.exec(route.request().url());
      if (commit && process.env.CIVITA_TEST_RESOLVE_COMMITS === "1") {
        const sha = execFileSync("git", ["ls-remote", `https://github.com/civita-network/${commit[1]}`, "refs/heads/main"], { encoding: "utf8" }).slice(0, 40);
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sha }) });
      }
      const response = await fetch(route.request().url());
      const headers = Object.fromEntries(response.headers);
      delete headers["content-encoding"];
      delete headers["content-length"];
      await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    });
  }
  const frame = page.frameLocator('iframe[title="CIVITA scientific resources"]');
  const trigger = frame.getByRole("button", { name: "Development Resources" });

  // The action appears on the Boundary Interface Types page only.
  for (const [id, title] of [["geometry-library", null], ["tests", "Tests"], ["test_types", "Test Types"], ["boundary-interfaces", "Boundary Interfaces"]]) {
    await page.goto(new URL(`/explore#${id}`, base).href);
    if (title) await frame.locator("#page-title", { hasText: title }).waitFor();
    else await frame.getByRole("button", { name: "Contribute a New Geometry" }).waitFor();
    assert.equal(await frame.locator(".boundary-interface-action:visible").count(), 0, id);
  }
  await page.goto(new URL("/explore#boundary_interface_types", base).href);
  await frame.locator("#page-title", { hasText: "Boundary Interface Types" }).waitFor();
  await trigger.waitFor();
  assert.equal(await frame.locator(".boundary-interface-action:visible").count(), 1);
  assert.equal(await frame.locator(":is(.geometry-action, .test-action):visible").count(), 0);
  // The canonical platen entry remains listed (its definition and illustration are checked by boundary-interfaces-entity.mjs).
  await frame.locator("#entries > details.entry .entry-title", { hasText: "platen" }).waitFor();
  if (screenshots) await page.screenshot({ path: resolve(screenshots, "boundary-interface-types-page.png") });

  const dialog = frame.getByRole("dialog", { name: "Boundary Interface Development Resources" });
  await trigger.click();
  await dialog.waitFor();
  const content = dialog.locator(".geometry-form-content");
  assert.ok(await content.evaluate(element => element === document.activeElement));
  assert.deepEqual(await dialog.locator(".bi-resources > li > h3").allTextContents(),
    ["Scientific Development Guidelines", "Independent Audit Checklist"]);
  assert.match(await dialog.locator("#boundary-interface-resources-summary").textContent(), /not canonical Boundary Interface Type definitions and not Skills/);
  assert.equal(await dialog.getByText(/download .*skill/i).count(), 0);
  if (screenshots) await page.screenshot({ path: resolve(screenshots, "boundary-interface-resources-dialog.png") });

  for (const [index, resource] of expected.entries()) {
    const section = dialog.locator(".bi-resources > li").nth(index);
    assert.equal(await section.getByRole("link", { name: `${resource.name} on GitHub` }).getAttribute("href"),
      `${repository}/blob/main/${resource.file}`);
    assert.equal(await section.getByRole("link", { name: "Published revision" }).getAttribute("href"),
      `${repository}/blob/${resourceRevision}/${resource.file}`);
    assert.equal(await section.getByRole("link", { name: "CC BY 4.0", exact: true }).getAttribute("href"), "https://creativecommons.org/licenses/by/4.0/");
    const article = section.locator("article.bi-markdown");
    assert.equal(await article.isVisible(), false);
    await section.locator("summary").click();
    await article.waitFor();
    // The published document is exactly the rendering of the authoritative Markdown.
    // Both sides are serialized by the same HTML parser before comparison.
    const normalized = await article.evaluate((_, html) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      return template.innerHTML.trim();
    }, resource.html);
    assert.equal((await article.innerHTML()).trim(), normalized);
    await article.getByRole("heading", { name: "License" }).waitFor();
    assert.match(await article.textContent(), /licensed under Creative Commons Attribution 4\.0 International \(CC BY 4\.0\) \(BI-F17, CIVITA-ADR-EDB-0018\)\. Attribute CIVITA/);
    for (const link of await article.locator("a").all()) {
      assert.match(await link.getAttribute("href"), /^https:\/\//);
      assert.equal(await link.getAttribute("target"), "_blank");
    }
  }

  // A cross-reference opens the other document in the dialog.
  await dialog.locator("details").evaluateAll(details => details.forEach(element => { element.open = false; }));
  await dialog.locator(".bi-resources > li").nth(0).locator("summary").click();
  await dialog.locator('[data-bi-resource="guidelines"] [data-bi-resource-link="audit-checklist"]').first().click();
  await dialog.locator('[data-bi-resource="audit-checklist"] article').waitFor();
  assert.ok(await dialog.isVisible());
  assert.equal(page.context().pages().length, 1);

  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Tab");
  assert.ok(await content.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(element => element === document.activeElement));

  await trigger.click();
  await dialog.getByRole("link", { name: "Boundary Interface Types", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });

  // The Geometry and Test Skill dialogs are unaffected.
  await page.goto(new URL("/explore#geometry-library", base).href);
  await frame.getByRole("button", { name: "Contribute a New Geometry" }).click();
  await frame.getByRole("dialog", { name: "Contribute a New Geometry" }).getByRole("link", { name: "Download Geometry Authoring Skill" }).waitFor();
  await frame.getByRole("dialog", { name: "Contribute a New Geometry" }).getByRole("button", { name: "Close" }).click();
  await page.goto(new URL("/explore#tests", base).href);
  await frame.getByRole("button", { name: "Contribute a New Test" }).click();
  await frame.getByRole("dialog", { name: "Contribute a New Test" }).getByRole("link", { name: "Download Test Development Skill" }).waitFor();
  await frame.getByRole("dialog", { name: "Contribute a New Test" }).getByRole("button", { name: "Close" }).click();

  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(new URL("/explore#boundary_interface_types", base).href);
    await trigger.click();
    await dialog.waitFor();
    await dialog.locator("details.bi-document").evaluateAll(details => details.forEach(element => { element.open = true; }));
    await dialog.locator('[data-bi-resource="audit-checklist"] .bi-table').first().scrollIntoViewIfNeeded();
    const box = await dialog.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${width}px dialog`);
    assert.ok(await content.evaluate(element => element.scrollWidth <= element.clientWidth), `${width}px no horizontal overflow`);
    if (screenshots) await page.screenshot({ path: resolve(screenshots, `boundary-interface-resources-mobile-${width}.png`) });
    await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []);
  console.log("Boundary Interface development resources: placement, authoritative content, references, licensing, focus, unaffected Skill dialogs and narrow layouts passed.");
} finally {
  await browser.close();
}
