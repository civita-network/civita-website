import { createHash } from "node:crypto";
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
const submissionRepository = "https://github.com/civita-network/civita-contributions";
const contributionGuide = `${submissionRepository}/blob/main/CONTRIBUTING.md`;
const skillVersion = "0.5.0";
const skillFile = `civita-geometry-authoring-v${skillVersion}.zip`;
const skillArchive = `https://raw.githubusercontent.com/civita-network/civita-skills/95b88464367cb00383552df1454ba6ff7cb83ddf/skills/geometry-authoring/distribution/${skillFile}`;
const skillChecksum = "74aa329e2bad490568362b53769f5225bf79ecc3173b34d168a67785b9fb0056";
const promptSource = "https://raw.githubusercontent.com/civita-network/civita-skills/a1dd3c7b64de69987b0e630e31a1c3cc5ba29488/skills/geometry-authoring/SUBMISSION_PROMPT.md";
const [archiveResponse, promptResponse] = await Promise.all([fetch(skillArchive), fetch(promptSource)]);
if (!archiveResponse.ok) throw new Error(`Could not retrieve the skill ZIP: HTTP ${archiveResponse.status}`);
if (createHash("sha256").update(Buffer.from(await archiveResponse.arrayBuffer())).digest("hex") !== skillChecksum) {
  throw new Error("Geometry Authoring Skill ZIP does not match the published SHA-256");
}
if (!promptResponse.ok) throw new Error(`Could not retrieve the submission prompt: HTTP ${promptResponse.status}`);
const prompt = (await promptResponse.text()).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
embedded = replaceOnce(embedded, '        <p class="description" id="description"></p>', `        <p class="description" id="description"></p>
        <p class="description standard-geometry-guidance">The Standardized Geometry Library represents externally standardized geometric configurations based on existing generic geometry definitions. The current CIVITA Geometry Authoring Skill supports the preparation and submission of new generic geometry types. A dedicated authoring and contribution workflow for standardized geometries has yet to be established.</p>`);
embedded = replaceOnce(embedded, '            <button class="button" id="refresh" type="button">Refresh</button>', `            <button class="button geometry-action" id="geometry-skill-open" type="button" aria-haspopup="dialog" aria-controls="geometry-skill-dialog" hidden>Contribute a New Geometry</button>
            <button class="button" id="refresh" type="button">Refresh</button>`);
embedded = replaceOnce(embedded, "</body>", `  <dialog id="geometry-skill-dialog" aria-labelledby="geometry-skill-title" aria-describedby="geometry-skill-summary">
    <form class="geometry-dialog-layout" method="dialog">
      <div class="geometry-form-content" tabindex="0" aria-labelledby="geometry-skill-title" autofocus>
        <h2 id="geometry-skill-title">Contribute a New Geometry</h2>
        <p id="geometry-skill-summary">Vetted CIVITA scientific working group members can propose new generic geometry types. Prepare your candidate with the CIVITA Geometry Authoring Skill v${skillVersion} (public preview), then submit the contribution package through the private CIVITA contribution repository.</p>
        <ol class="geometry-skill-steps">
          <li>
            <h3>Check existing geometries</h3>
            <p>The <a href="/explore#geometry-library" target="_parent" data-geometry-library>Generic Geometry Library</a> defines geometry types, independent parameters, coordinate conventions, and geometric constraints. The <a href="/explore#standard-geometry-library" target="_parent" data-geometry-library>Standardized Geometry Library</a> represents externally designated configurations based on those definitions. Inspect both libraries and propose a new generic geometry only when existing parametrized definitions cannot adequately represent your configuration.</p>
          </li>
          <li>
            <h3>Prepare the Geometry contribution</h3>
            <p>The skill ZIP contains instructions, templates, authoritative scientific references, and validation tools. Attach the complete ZIP to a compatible AI environment or extract and install the skill using the environment’s supported procedure.</p>
            <p>Check whether your environment can read and extract ZIPs, follow scientific authoring instructions, generate scientific and supporting files, run the applicable official validators, and create the contribution ZIP. These capabilities vary by environment.</p>
            <p>Work with your assistant to develop the definition, establish parameters and admissibility conditions, and prepare the required graphical representation. Explicitly confirm the scientific definition and perform the applicable verification.</p>
            <div class="geometry-references">
              <a class="button geometry-primary" id="geometry-skill-download" href="${skillArchive}" download="${skillFile}" target="_blank" rel="noopener noreferrer">Download Geometry Authoring Skill</a>
              <a href="https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring" target="_blank" rel="noopener noreferrer">Skill documentation</a>
            </div>
          </li>
          <li>
            <h3>Review the Geometry contribution ZIP</h3>
            <p>The downloaded Authoring Skill ZIP provides the instructions. The Geometry contribution ZIP is the package the skill generates for submission. The skill automatically names it <code>&lt;lastname&gt;_&lt;YYYY&gt;_&lt;MM&gt;_&lt;DD&gt;_&lt;n&gt;_&lt;geometry_name&gt;.zip</code>, for example <code>researcher_2026_12_06_1_hollow_truncated_cone.zip</code>.</p>
            <p>Inspect the complete output before authorizing submission, including the scientific definition, figures, interaction records, supporting inputs, and verification reports. Essential root files are <code>geometry.json</code>, <code>geometry.tex</code>, <code>INTERACTION.md</code>, and <code>REPORT.md</code>.</p>
            <p>All authorized collaborators of the private repository can inspect and download submitted packages. Confirm you have permission to share every file. Remove credentials, unnecessary personal information, unauthorized third-party material, and anything else that cannot be shared with the group. Complete corrections and redactions before authorizing the final ZIP.</p>
          </li>
          <li>
            <h3>Obtain repository access</h3>
            <p>Vetted CIVITA scientific working group members are invited as outside collaborators with Write permission limited to the private <code>civita-contributions</code> repository. You need a GitHub account and must accept the repository invitation. CIVITA GitHub organization membership is optional for submission, and onboarding grants access only to this repository.</p>
            <p>If you need access, email <a href="mailto:contact@civita.network">contact@civita.network</a>.</p>
          </li>
          <li>
            <h3>Submit the Geometry contribution ZIP</h3>
            <h4>AI-assisted submission (recommended)</h4>
            <p>Give the completed contribution ZIP and companion prompt to an AI coding agent with access to the files and an authenticated GitHub environment. An ordinary chat model without these capabilities cannot submit for you. Review and explicitly authorize the proposed submission before the agent uploads the ZIP or opens a pull request.</p>
            <button class="button" type="button" id="geometry-prompt-copy">Copy Submission Prompt</button>
            <textarea id="geometry-submission-prompt" aria-label="Submission prompt" readonly hidden>${prompt}</textarea>
            <p id="geometry-prompt-status" role="status"></p>
            <h4>Manual submission</h4>
            <p>With access to the private repository, follow the <a href="${contributionGuide}" target="_blank" rel="noopener noreferrer">manual GitHub submission guide</a>.</p>
            <p>Submit to <a href="${submissionRepository}" target="_blank" rel="noopener noreferrer">civita-contributions</a> in <code>civita-geometry-contributions/submissions/</code>. The directory determines which automatic resource validator runs.</p>
            <ul>
              <li>Submit exactly one complete, unchanged contribution ZIP on a dedicated branch and open a pull request targeting <code>main</code>.</li>
              <li>Keep every existing archived submission intact and make all contributor commits on the dedicated branch.</li>
              <li>Use a new filename for each revision. Resolve filename collisions by renaming the file while preserving the authorized ZIP bytes.</li>
            </ul>
          </li>
          <li>
            <h3>Verify administrative acceptance</h3>
            <p>GitHub Actions runs common administrative checks and invokes the Geometry validator based on the submission directory. Open the pull request’s Checks tab to inspect the result and read the Actions logs. For failures, follow the <a href="${contributionGuide}#troubleshoot-validation" target="_blank" rel="noopener noreferrer">validation troubleshooting instructions</a>. These administrative checks are separate from the skill’s scientific preparation checks.</p>
            <p>Under GitHub Free, CIVITA applies submission and merge restrictions procedurally. A designated CIVITA maintainer independently verifies the exact submitted commit against current authoritative <code>main</code> with trusted validation code before manually merging. Leave the merge to the designated maintainer. A successful merge acknowledges receipt and archival of the original ZIP.</p>
          </li>
        </ol>
        <section class="geometry-workflows" aria-labelledby="geometry-workflows-title">
          <h3 id="geometry-workflows-title">CIVITA scientific contribution workflows</h3>
          <ol>
            <li><strong>Scientific Resource Submission</strong> is operational for generic Geometry contributions.</li>
            <li><strong>Scientific Resource Review</strong> is a separate development activity under Workstream 08.07.</li>
            <li><strong>Scientific Resource Integration and Release</strong> is a separate development activity under Workstream 08.08.</li>
          </ol>
          <p>Automatic validation and administrative acceptance cover archival only. Scientific approval, allocation of definitive scientific identifiers, integration into the authoritative Geometry Library, and inclusion in an official CIVITA release require separate workflows.</p>
        </section>
      </div>
      <div class="geometry-controls">
        <button class="button" type="submit">Close</button>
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
