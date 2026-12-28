// BI-F19 (CIVITA-ADR-EDB-0018): rendering of the Boundary Interface development resources for the embedded Browser.
// Offline. With CIVITA_EXPERIMENTAL_SCHEMA_DIR pointing to a checkout of civita-experimental-database-schema at the
// pinned revision, the published documents are also checked against their checksums and every reference they make.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import {
  blobUrl, boundaryInterfaceResources, dialogMarkup, rawUrl, renderResource, resolveLink, resourceRevision,
} from "../scripts/boundary-interface-resources.mjs";

const base = `https://github.com/civita-network/civita-experimental-database-schema/blob/${resourceRevision}/`;

test("the two resources keep their approved names and authoritative files", () => {
  assert.match(resourceRevision, /^[0-9a-f]{40}$/);
  assert.deepEqual(boundaryInterfaceResources.map(({ name, file }) => [name, file]), [
    ["Scientific Development Guidelines", "BOUNDARY_INTERFACE_DEVELOPMENT_GUIDELINES.md"],
    ["Independent Audit Checklist", "BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md"],
  ]);
  for (const { name, sha256 } of boundaryInterfaceResources) {
    assert.doesNotMatch(name, /skill/i);
    assert.match(sha256, /^[0-9a-f]{64}$/);
  }
  assert.equal(rawUrl("A.md"), `https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/${resourceRevision}/A.md`);
  assert.equal(blobUrl("A.md"), base + "A.md");
});

test("references resolve to the pinned revision and cross-references name the other resource", () => {
  assert.deepEqual(resolveLink("https://creativecommons.org/licenses/by/4.0/"), { href: "https://creativecommons.org/licenses/by/4.0/", external: true });
  assert.deepEqual(resolveLink("BOUNDARY_INTERFACES_ENTITY.md#integrating-an-approved-boundary-interface-type"), {
    href: base + "BOUNDARY_INTERFACES_ENTITY.md#integrating-an-approved-boundary-interface-type", external: true,
    resource: undefined, path: "BOUNDARY_INTERFACES_ENTITY.md",
  });
  assert.equal(resolveLink("BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md").resource, "audit-checklist");
  assert.equal(resolveLink("BOUNDARY_INTERFACE_DEVELOPMENT_GUIDELINES.md").resource, "guidelines");
  assert.equal(resolveLink("boundary-interface-figures/README.md").href, base + "boundary-interface-figures/README.md");
  for (const href of ["http://example.org", "/LICENSING.md", "../LICENSING.md", "a/../b.md", "./a.md", "#section",
    "javascript:alert(1)", "mailto:a@example.org", "a b.md", "C:\\a.md"]) {
    assert.throws(() => resolveLink(href), /Unsupported reference/, href);
  }
});

test("Markdown is rendered with shifted headings, scrollable tables, safe links and no raw HTML", () => {
  const { html, references } = renderResource([
    "# Title", "", "## Section", "", "Text with `code`, **bold** and [checklist](BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md).", "",
    "| A | B |", "| --- | --- |", "| [x](https://example.org/x) | 2 |", "", "<script>alert(1)</script>", "",
    "1. one", "2. two",
  ].join("\n"));
  assert.match(html, /<h4>Title<\/h4>/);
  assert.match(html, /<h5>Section<\/h5>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<div class="bi-table" tabindex="0" role="region" aria-label="Table"><table>/);
  assert.match(html, /<ol>\s*<li>one<\/li>/);
  assert.ok(html.includes(`<a href="${base}BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md" target="_blank" rel="noopener noreferrer" data-bi-resource-link="audit-checklist">checklist</a>`));
  assert.ok(html.includes('<a href="https://example.org/x" target="_blank" rel="noopener noreferrer">x</a>'));
  assert.doesNotMatch(html, /<script|alert/);
  assert.equal(references.length, 2);
  assert.throws(() => renderResource("![figure](figure.svg)"), /Images are not expected/);
  assert.throws(() => renderResource("[up](../secret.md)"), /Unsupported reference/);
});

test("the dialog lists both resources with GitHub, revision and license links", () => {
  const markup = dialogMarkup([{ html: "<p>G</p>" }, { html: "<p>C</p>" }]);
  assert.match(markup, /<h2 id="boundary-interface-resources-title">Boundary Interface Development Resources<\/h2>/);
  assert.deepEqual([...markup.matchAll(/<h3>([^<]+)<\/h3>/g)].map(match => match[1]),
    ["Scientific Development Guidelines", "Independent Audit Checklist"]);
  for (const { file } of boundaryInterfaceResources) {
    assert.ok(markup.includes(`https://github.com/civita-network/civita-experimental-database-schema/blob/main/${file}`));
    assert.ok(markup.includes(base + file));
  }
  assert.equal(markup.match(/https:\/\/creativecommons\.org\/licenses\/by\/4\.0\//g).length, 2);
  assert.match(markup, /not Skills/);
});

const checkout = process.env.CIVITA_EXPERIMENTAL_SCHEMA_DIR;
test("published documents match the pinned checksums and resolve every reference", { skip: !checkout && "set CIVITA_EXPERIMENTAL_SCHEMA_DIR" }, async () => {
  const git = (...args) => execFileSync("git", ["-C", resolve(checkout), ...args], { encoding: "utf8" });
  for (const resource of boundaryInterfaceResources) {
    const bytes = Buffer.from(git("show", `${resourceRevision}:${resource.file}`));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), resource.sha256, resource.file);
    const { html, references } = renderResource(bytes.toString("utf8"));
    assert.ok(references.length > 0);
    for (const { path } of references.filter(reference => reference.path)) {
      assert.match(git("cat-file", "-t", `${resourceRevision}:${path.replace(/\/$/, "")}`), /^(blob|tree)/, path);
    }
    assert.match(html, /<h5>License<\/h5>/);
    assert.ok(html.includes("Creative Commons Attribution 4.0 International (CC BY 4.0)"));
  }
  const generated = await readFile(new URL("../public/civita-browser/index.html", import.meta.url), "utf8");
  for (const resource of boundaryInterfaceResources) {
    const { html } = renderResource(git("show", `${resourceRevision}:${resource.file}`));
    assert.ok(generated.includes(html), `${resource.file} in the generated Browser`);
  }
});
