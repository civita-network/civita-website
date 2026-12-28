// BI-F19 (CIVITA-ADR-EDB-0018): Boundary Interface development resources for the embedded Browser.
// The Scientific Development Guidelines and the Independent Audit Checklist are published from the authoritative
// Experimental Database Schema repository at a pinned commit, verified by SHA-256 and rendered from Markdown with the
// Website's existing react-markdown and remark-gfm. They are researcher development and verification resources, not
// Skills and not canonical Boundary Interface Type definitions. Their text is never edited here.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const schemaRepository = "https://github.com/civita-network/civita-experimental-database-schema";
export const resourceRevision = "4ce99f9b2b318de3dfb6394fd8ec2a9bd7f4ad72";

export const boundaryInterfaceResources = [
  {
    id: "guidelines",
    name: "Scientific Development Guidelines",
    file: "BOUNDARY_INTERFACE_DEVELOPMENT_GUIDELINES.md",
    sha256: "a3fde782d0cf2bd30892e56e20c9696ca5c1379053266571df3f9333ebb1c894",
    summary: "Minimum scientific deliverables and acceptance conditions for developing an individual canonical Boundary Interface type.",
  },
  {
    id: "audit-checklist",
    name: "Independent Audit Checklist",
    file: "BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md",
    sha256: "2bc4496d76875ff716bd5c5b73eb9510a008ef62c850325289ff4f151fd4e4c4",
    summary: "Review areas, dispositions and reporting requirements for the independent scientific and technical review of a candidate Boundary Interface type.",
  },
];

export const rawUrl = (file, revision = resourceRevision) =>
  `https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/${revision}/${file}`;
export const blobUrl = (file, revision = resourceRevision) => `${schemaRepository}/blob/${revision}/${file}`;

const escapeHtml = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/**
 * Resolve a Markdown link of a published document. Absolute HTTPS links are kept. A repository-relative link is
 * resolved against the pinned revision of the schema repository; a link to the other published resource also names
 * that resource so that the dialog can open it in place. Any other form (other schemes, absolute paths, traversal,
 * same-document fragments) is rejected so that an unexpected reference is reviewed instead of published.
 */
export function resolveLink(href, revision = resourceRevision) {
  if (/^https:\/\//.test(href)) return { href, external: true };
  const match = /^([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\/?)(#[A-Za-z0-9_-]+)?$/.exec(href);
  if (!match || match[1].split("/").some(segment => segment === "." || segment === "..")) {
    throw new Error(`Unsupported reference in a Boundary Interface development resource: ${href}`);
  }
  const [, path, fragment = ""] = match;
  const resource = boundaryInterfaceResources.find(({ file }) => file === path);
  return { href: blobUrl(path, revision) + fragment, external: true, resource: resource?.id, path };
}

/** Render one published document to static HTML for the dialog. Heading levels are shifted below the dialog's own. */
export function renderResource(markdown, revision = resourceRevision) {
  const references = [];
  const withoutNode = props => {
    const rest = { ...props };
    delete rest.node;
    return rest;
  };
  const heading = level => {
    const Heading = props => createElement(`h${Math.min(level + 3, 6)}`, withoutNode(props));
    Heading.displayName = `ResourceHeading${level}`;
    return Heading;
  };
  const components = {
    h1: heading(1), h2: heading(2), h3: heading(3), h4: heading(4), h5: heading(5), h6: heading(6),
    table: props => createElement("div", { className: "bi-table", tabIndex: 0, role: "region", "aria-label": "Table" },
      createElement("table", withoutNode(props))),
    a: ({ href = "", children }) => {
      const link = resolveLink(href, revision);
      references.push(link);
      return createElement("a", {
        href: link.href, target: "_blank", rel: "noopener noreferrer",
        ...(link.resource ? { "data-bi-resource-link": link.resource } : {}),
      }, children);
    },
    img: () => { throw new Error("Images are not expected in Boundary Interface development resources"); },
  };
  const html = renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm], components, skipHtml: true, urlTransform: url => url,
  }, markdown));
  return { html, references };
}

/** Dialog markup injected by scripts/sync-civita-browser.mjs. `documents` holds { html } in resource order. */
export function dialogMarkup(documents, revision = resourceRevision) {
  const sections = boundaryInterfaceResources.map((resource, index) => `          <li id="bi-resource-${resource.id}" data-bi-resource="${resource.id}">
            <h3>${escapeHtml(resource.name)}</h3>
            <p>${escapeHtml(resource.summary)} Published from <code>${resource.file}</code> at <code>${revision.slice(0, 7)}</code>. Licensed under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>; the attribution and licensing terms are stated in the document’s License section.</p>
            <div class="geometry-references">
              <a class="button geometry-primary" href="${schemaRepository}/blob/main/${resource.file}" target="_blank" rel="noopener noreferrer">${escapeHtml(resource.name)} on GitHub</a>
              <a href="${blobUrl(resource.file, revision)}" target="_blank" rel="noopener noreferrer">Published revision</a>
            </div>
            <details class="bi-document">
              <summary>Read the complete ${escapeHtml(resource.name)}</summary>
              <article class="bi-markdown" aria-label="${escapeHtml(resource.name)}">
${documents[index].html}
              </article>
            </details>
          </li>`).join("\n");
  return `  <dialog id="boundary-interface-resources-dialog" aria-labelledby="boundary-interface-resources-title" aria-describedby="boundary-interface-resources-summary">
    <form class="geometry-dialog-layout" method="dialog">
      <div class="geometry-form-content" tabindex="0" aria-labelledby="boundary-interface-resources-title" autofocus>
        <h2 id="boundary-interface-resources-title">Boundary Interface Development Resources</h2>
        <p id="boundary-interface-resources-summary">Researchers developing or independently reviewing an individual candidate Boundary Interface type use these development and verification resources (BI-F11, CIVITA-ADR-EDB-0018). They are not canonical Boundary Interface Type definitions and not Skills: the approved types and their definitions are those of the <a href="/explore#boundary_interface_types" target="_parent" data-bi-types>Boundary Interface Types</a> vocabulary. The authoritative documents are maintained on GitHub in the Experimental Database Schema repository.</p>
        <ul class="geometry-skill-steps bi-resources">
${sections}
        </ul>
      </div>
      <div class="geometry-controls">
        <button class="button" type="submit">Close</button>
      </div>
    </form>
  </dialog>`;
}
