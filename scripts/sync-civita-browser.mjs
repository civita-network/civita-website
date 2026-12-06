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
const schema = "https://github.com/civita-network/civita-schema";
const submissionRepository = "https://github.com/civita-network/civita-contributions";
const contributionGuide = "https://github.com/civita-network/civita-contributions/blob/main/civita-geometry-contributions/README.md";
const skillVersion = "0.5.0";
const skillFile = `civita-geometry-authoring-v${skillVersion}.zip`;
const skillArchive = `https://raw.githubusercontent.com/civita-network/civita-skills/95b88464367cb00383552df1454ba6ff7cb83ddf/skills/geometry-authoring/distribution/${skillFile}`;
const promptSource = "https://raw.githubusercontent.com/civita-network/civita-skills/a1dd3c7b64de69987b0e630e31a1c3cc5ba29488/skills/geometry-authoring/SUBMISSION_PROMPT.md";
const promptResponse = await fetch(promptSource);
if (!promptResponse.ok) throw new Error(`Could not retrieve the submission prompt: HTTP ${promptResponse.status}`);
const prompt = (await promptResponse.text()).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
embedded = replaceOnce(embedded, '            <button class="button" id="refresh" type="button">Refresh</button>', `            <a class="button geometry-action" href="${contributionGuide}" target="_blank" rel="noopener noreferrer">Geometry submission instructions</a>
            <button class="button geometry-action" id="geometry-skill-open" type="button" aria-haspopup="dialog" aria-controls="geometry-skill-dialog" hidden>Geometry Authoring Skill</button>
            <noscript><a class="button geometry-action" href="${skillArchive}" download="${skillFile}">Download Geometry Authoring Skill</a></noscript>
            <button class="button" id="refresh" type="button">Refresh</button>`);
embedded = replaceOnce(embedded, "</body>", `  <dialog id="geometry-skill-dialog" aria-labelledby="geometry-skill-title" aria-describedby="geometry-skill-summary">
    <form class="geometry-dialog-layout" method="dialog">
      <div class="geometry-form-content" tabindex="0" aria-labelledby="geometry-skill-title" autofocus>
        <h2 id="geometry-skill-title">Geometry Authoring Skill</h2>
        <p id="geometry-skill-summary">Version ${skillVersion}, public preview. Use this skill with an AI assistant to check existing CIVITA geometry definitions and prepare a validated candidate when a new generic geometry is needed.</p>
        <dl class="geometry-skill-zips">
          <div>
            <dt>Skill ZIP</dt>
            <dd><code>${skillFile}</code> contains instructions, templates, scientific references, and validation tools for your assistant.</dd>
          </div>
          <div>
            <dt>Private working ZIP</dt>
            <dd>The skill creates the complete contribution ZIP. Review every file and authorize sharing the package with the CIVITA working group.</dd>
          </div>
        </dl>
        <h3>How to use the skill</h3>
        <ol class="geometry-skill-steps">
          <li><strong>Obtain the skill.</strong> Use Download Skill ZIP below to get the complete CIVITA package.</li>
          <li><strong>Give the skill to your AI assistant.</strong> Attach the ZIP to an assistant that can read or extract its files and follow the instructions. If your assistant supports Agent Skills installation, follow its instructions to install the ZIP or the extracted <code>geometry-authoring</code> folder.</li>
          <li><strong>Describe the geometry.</strong> Provide a description, sketch, drawing, photograph, or draft scientific definition, with dimensions where available. Treat undimensioned photographs as qualitative and share only material you are authorized to share.</li>
          <li><strong>Check existing definitions.</strong> Compare your geometry with the generic and standardized libraries. If an existing entry represents it, use that entry and its parameters.</li>
          <li><strong>Develop the scientific definition.</strong> For a new generic geometry, define its parameters, units, bounds, coordinate conventions, constraints, assumptions, and associated figure.</li>
          <li><strong>Review and approve the definition.</strong> Explicitly confirm the scientific definition before final files are produced. Review and confirm any later scientific changes.</li>
          <li><strong>Generate and validate.</strong> Have the skill produce the candidate JSON and figure files, use the bundled specifications and official candidate validators, and check the figure separately. Record the specification revision, results, and any unperformed checks.</li>
          <li><strong>Review the outputs.</strong> Examine the generated definitions, figures, reports, interaction records, and original inputs. Exclude material you cannot share with the working group, credentials, and unnecessary personal information.</li>
          <li><strong>Submit the unchanged ZIP.</strong> Vetted CIVITA working group members follow the <a href="${contributionGuide}" target="_blank" rel="noopener noreferrer">Geometry submission instructions</a> to add one ZIP under <code>civita-geometry-contributions/submissions/</code> by pull request in the <a href="${submissionRepository}" target="_blank" rel="noopener noreferrer">private contribution archive</a>. All authorized repository members can inspect and download submitted packages.</li>
          <li><strong>Wait for archival.</strong> GitHub Actions reports administrative validation results. A designated CIVITA maintainer verifies the submission and merges it to acknowledge receipt and archival. Scientific review and approval, authoritative integration, and formal release follow separate workflows.</li>
        </ol>
        <textarea id="geometry-submission-prompt" aria-label="Submission prompt" readonly hidden>${prompt}</textarea>
        <p id="geometry-prompt-status" role="status"></p>
        <p class="geometry-references">
          <a href="${schema}/blob/main/geometry_library.json" target="_blank" rel="noopener noreferrer">Geometry Library</a>
          <a href="${schema}/blob/main/standard_geometry_library.json" target="_blank" rel="noopener noreferrer">Standardized Geometry Library</a>
          <a href="${schema}/blob/main/geometry_library.schema.json" target="_blank" rel="noopener noreferrer">Geometry schema</a>
          <a href="${schema}/blob/main/geometry_figure_design_standard.json" target="_blank" rel="noopener noreferrer">Figure design standard</a>
          <a href="https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring" target="_blank" rel="noopener noreferrer">Skill documentation</a>
          <a href="https://agentskills.io/clients" target="_blank" rel="noopener noreferrer">Agent Skills clients</a>
        </p>
      </div>
      <div class="geometry-controls">
        <button class="button" type="submit">Close</button>
        <button class="button" type="button" id="geometry-prompt-copy">Copy Submission Prompt</button>
        <a class="button geometry-primary" id="geometry-skill-download" href="${skillArchive}" download="${skillFile}" target="_blank" rel="noopener noreferrer">Download Skill ZIP</a>
      </div>
    </form>
  </dialog>
  <script src="./resource-links.js"></script>
  <script type="module" src="./geometry-skill.mjs"></script>
</body>`);
embedded = replaceOnce(embedded, "<!doctype html>", `<!doctype html>
<!-- Generated by scripts/sync-civita-browser.mjs from civita-network/civita-browser@${revision}. -->`);

const output = new URL("../public/civita-browser/", import.meta.url);
await Promise.all([
  writeFile(new URL("index.html", output), embedded.trimEnd() + "\n"),
  writeFile(new URL("LICENSE", output), license),
]);
