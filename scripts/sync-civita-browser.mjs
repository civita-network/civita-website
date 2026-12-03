import { writeFile } from "node:fs/promises";

const revision = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(revision ?? "")) {
  throw new Error("Usage: node scripts/sync-civita-browser.mjs <full civita-browser commit SHA>");
}

const source = `https://raw.githubusercontent.com/civita-network/civita-browser/${revision}/`;
async function download(path) {
  const response = await fetch(source + path);
  if (!response.ok) throw new Error(`Could not download ${path}: HTTP ${response.status}`);
  return response.text();
}

function replaceOnce(html, marker, replacement) {
  if (html.indexOf(marker) === -1 || html.indexOf(marker) !== html.lastIndexOf(marker)) {
    throw new Error(`Expected one Browser integration marker: ${marker}`);
  }
  return html.replace(marker, () => replacement);
}

const [html, license] = await Promise.all([download("civita-browser.html"), download("LICENSE")]);
const standaloneHeader = html.match(/^  <header class="masthead">[\s\S]*?^  <\/header>\r?\n/m);
if (!standaloneHeader) throw new Error("Expected the standalone Browser masthead");

let embedded = replaceOnce(html, standaloneHeader[0], "");
embedded = replaceOnce(embedded, "</head>", '  <link rel="stylesheet" href="./embedded-layout.css">\n</head>');
embedded = replaceOnce(embedded, '    <nav class="sidebar" id="navigation" aria-label="CIVITA resources"></nav>', `    <aside class="navigation-panel">
      <div class="navigation-heading">
        <span class="navigation-label">Navigation</span>
        <button class="button" id="navigation-toggle" type="button" aria-label="Toggle scientific navigation" aria-controls="navigation" aria-expanded="true">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2"/>
            <path d="M8 4v16m8-12-4 4 4 4"/>
          </svg>
        </button>
      </div>
      <nav class="sidebar" id="navigation" aria-label="CIVITA resources"></nav>
    </aside>`);
embedded = replaceOnce(embedded, '    selectResource(routes.get(initialResource));', '');
embedded = replaceOnce(embedded, '            <button class="button" id="refresh" type="button">Refresh</button>', `            <button class="button geometry-action geometry-primary" id="suggest-geometry" type="button" aria-describedby="geometry-suggest-status" disabled>Suggest New Geometry</button>
            <div class="geometry-action geometry-skill-download">
              <a class="button" href="https://raw.githubusercontent.com/civita-network/civita-skills/a4847fb19e50a19cc17ef7d638d2cfe72e0af358/skills/geometry-authoring/distribution/civita-geometry-authoring-v0.2.0.zip" download="civita-geometry-authoring-v0.2.0.zip" aria-describedby="geometry-skill-caption">Download Authoring Skill</a>
              <small id="geometry-skill-caption">Geometry Authoring Skill v0.2.0 · Preview · ZIP</small>
            </div>
            <button class="button" id="refresh" type="button">Refresh</button>
            <p class="geometry-action geometry-suggest-status" id="geometry-suggest-status" role="status"><span id="geometry-suggest-message">Checking contribution access…</span><span id="geometry-suggest-sign-in" hidden><a href="/login" target="_top">Sign in</a> to suggest a new geometry.</span></p>`);
embedded = replaceOnce(embedded, "</body>", `  <dialog id="geometry-dialog" aria-labelledby="geometry-dialog-title">
    <form id="geometry-form" method="post" enctype="multipart/form-data">
      <div class="geometry-form-content">
        <h2 id="geometry-dialog-title">Suggest New Geometry</h2>
        <p id="geometry-availability" role="status">Checking submission availability…</p>
        <div id="geometry-auth" class="geometry-auth" role="status" hidden>
          <p id="geometry-auth-message"></p>
          <p class="geometry-auth-actions"><a class="button geometry-primary" id="geometry-sign-in" href="/login?next=/account" target="_blank" rel="noopener">Sign in to CIVITA</a> <button class="button" id="geometry-auth-check" type="button">I have signed in</button></p>
        </div>
        <p>Upload the <code>civita_geometry_&lt;geometry_name&gt;.zip</code> produced by the CIVITA Geometry Authoring Skill. Review the entire ZIP, including the interaction record and original inputs, and remove confidential or unauthorized material before uploading.</p>
        <p>Keep <code>geometry.json</code>, <code>geometry.tex</code>, <code>INTERACTION.md</code>, and <code>REPORT.md</code> at the archive root. The ZIP limit is 3.8 MB compressed and 20 MB expanded. When intake is available, Check ZIP sends only the archive for validation.</p>
        <p class="geometry-references">
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_library.json" target="_blank" rel="noopener">Geometry Library</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_library.schema.json" target="_blank" rel="noopener">Geometry schema</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_figure_design_standard.json" target="_blank" rel="noopener">Figure Design Standard</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/figures/geometries/tikz/civita_geometry_style.tex" target="_blank" rel="noopener">Shared TikZ style</a>
        </p>
        <div class="geometry-fields">
          <label class="geometry-field-wide">Geometry contribution ZIP <input name="archive" type="file" accept=".zip,application/zip" required></label>
          <label>Your name <small>(Optional, for attribution and correspondence)</small><input name="fullName" maxlength="160" autocomplete="name"></label>
          <label>Contact email <small>(Optional, for correspondence)</small><input name="email" type="email" maxlength="254" autocomplete="email"></label>
          <label class="geometry-field-wide">Additional comments <small>(Optional)</small><textarea name="comments" maxlength="3000" rows="3"></textarea></label>
        </div>
        <p>Your optional contact details and comments are kept in the private review issue, separate from the ZIP. The original ZIP is kept for review. Account identity and scientific attribution are handled separately. Scientific and figure review are required after the automated checks.</p>
        <label class="geometry-acknowledgment"><input type="checkbox" name="acknowledgment" value="accepted" required> <span id="geometry-acknowledgment-text"></span></label>
        <p class="geometry-references"><a id="geometry-licensing" target="_blank" rel="noopener">CIVITA Licensing Policy</a> <a id="geometry-guidelines" target="_blank" rel="noopener">Contribution Guidelines</a></p>
      </div>
      <div class="geometry-controls">
        <p id="geometry-result" role="status" aria-live="polite" hidden></p>
        <p id="geometry-retry" hidden></p>
        <button class="button" id="cancel-geometry" type="button">Cancel</button>
        <button class="button" id="check-geometry" type="button">Check ZIP</button>
        <button class="button geometry-primary" id="submit-geometry" type="submit" disabled>Submit Geometry</button>
      </div>
    </form>
  </dialog>
  <script src="./resource-links.js"></script>
  <script type="module" src="./geometry-contribution.mjs"></script>
</body>`);
embedded = replaceOnce(embedded, "<!doctype html>", `<!doctype html>
<!-- Generated by scripts/sync-civita-browser.mjs from civita-network/civita-browser@${revision}. -->`);

const output = new URL("../public/civita-browser/", import.meta.url);
await Promise.all([
  writeFile(new URL("index.html", output), embedded.trimEnd() + "\n"),
  writeFile(new URL("LICENSE", output), license),
]);
