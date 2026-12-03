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
    <form id="geometry-form">
      <div class="geometry-form-content">
        <h2 id="geometry-dialog-title">Suggest New Geometry</h2>
        <p id="geometry-availability" role="status">Checking submission availability…</p>
        <div id="geometry-auth" class="geometry-auth" role="status" hidden>
          <p id="geometry-auth-message"></p>
          <p class="geometry-auth-actions"><a class="button geometry-primary" id="geometry-sign-in" href="/login?next=/account" target="_blank" rel="noopener">Sign in to CIVITA</a> <button class="button" id="geometry-auth-check" type="button">I have signed in</button></p>
        </div>
        <p>You can prepare and check your files before submitting.</p>
        <p>Upload one geometry JSON object and its editable LaTeX/TikZ figure using the shared CIVITA style. A compiled PDF is encouraged. You can also include an original PDF, PNG, or JPG sketch.</p>
        <p>Use lowercase letters, digits, and underscores for the proposed name, starting with a letter. The JSON name must match. An official geometry ID and figure path are assigned during integration.</p>
        <p class="geometry-references">
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_library.json" target="_blank" rel="noopener">Geometry Library</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_library.schema.json" target="_blank" rel="noopener">Geometry schema</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/geometry_figure_design_standard.json" target="_blank" rel="noopener">Figure Design Standard</a>
          <a href="https://github.com/civita-network/civita-schema/blob/main/figures/geometries/tikz/civita_geometry_style.tex" target="_blank" rel="noopener">Shared TikZ style</a>
        </p>
        <div class="geometry-fields">
          <label class="geometry-field-wide">Proposed geometry name <input name="name" required maxlength="120" placeholder="hollow_cylinder" aria-describedby="geometry-name-feedback"></label>
          <p class="geometry-field-wide" id="geometry-name-feedback" aria-live="polite"></p>
          <label>Your name <small>(Optional, for attribution and correspondence)</small><input name="fullName" maxlength="160" autocomplete="name"></label>
          <label>Contact email <small>(Optional, for correspondence)</small><input name="email" type="email" maxlength="254" autocomplete="email"></label>
          <div class="geometry-file"><label>Geometry definition JSON <input name="geometry" type="file" accept=".json" required></label><button class="button" type="button" data-remove="geometry" hidden>Remove JSON</button></div>
          <div class="geometry-file"><label>LaTeX/TikZ source <input name="figure" type="file" accept=".tex" required></label><button class="button" type="button" data-remove="figure" hidden>Remove source</button></div>
          <div class="geometry-file"><label>Compiled geometry PDF <small>(Optional, encouraged)</small><input name="pdf" type="file" accept=".pdf"></label><button class="button" type="button" data-remove="pdf" hidden>Remove PDF</button></div>
          <div class="geometry-file"><label>Original geometry sketch <small>(Optional)</small><input name="sketch" type="file" accept=".pdf,.png,.jpg,.jpeg"></label><button class="button" type="button" data-remove="sketch" hidden>Remove sketch</button></div>
          <label class="geometry-field-wide">Additional comments <small>(Optional)</small><textarea name="comments" maxlength="3000" rows="3"></textarea></label>
        </div>
        <p>Your name and email are optional. They are used only to correspond about this submission and are kept in its private review record, not in the submitted files. Your CIVITA sign-in is not recorded with the submission and does not establish authorship. You are responsible for verifying the submitted content. Passing validation does not approve the geometry or add it to the library.</p>
        <label class="geometry-acknowledgment"><input type="checkbox" name="acknowledgment" value="accepted" required> <span id="geometry-acknowledgment-text"></span></label>
        <p class="geometry-references"><a id="geometry-licensing" target="_blank" rel="noopener">CIVITA Licensing Policy</a> <a id="geometry-guidelines" target="_blank" rel="noopener">Contribution Guidelines</a></p>
      </div>
      <div class="geometry-controls">
        <p id="geometry-result" role="status" aria-live="polite" hidden></p>
        <button class="button" id="cancel-geometry" type="button">Cancel</button>
        <button class="button" id="check-geometry" type="button">Check files</button>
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
