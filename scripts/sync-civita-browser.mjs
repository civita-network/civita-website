import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import {
  boundaryInterfaceResources, dialogMarkup as boundaryInterfaceDialog, rawUrl as boundaryInterfaceRawUrl, renderResource,
} from "./boundary-interface-resources.mjs";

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
const skillVersion = "0.7.0";
const skillFile = `civita-geometry-authoring-v${skillVersion}.zip`;
const skillArchive = `https://raw.githubusercontent.com/civita-network/civita-skills/75eea9ec9ff3035b23395ab683104ce3d1d004b1/skills/geometry-authoring/distribution/${skillFile}`;
const skillChecksum = "1b1542e47003ef18150567beef8af9b698f273ab07a3fe96b9a0967d4f178bf3";
const promptSource = "https://raw.githubusercontent.com/civita-network/civita-skills/0375c960825c6cc221e7ebd49330d6c3ad4d7868/skills/geometry-authoring/SUBMISSION_PROMPT.md";
const [archiveResponse, promptResponse] = await Promise.all([fetch(skillArchive), fetch(promptSource)]);
if (!archiveResponse.ok) throw new Error(`Could not retrieve the skill ZIP: HTTP ${archiveResponse.status}`);
if (createHash("sha256").update(Buffer.from(await archiveResponse.arrayBuffer())).digest("hex") !== skillChecksum) {
  throw new Error("Geometry Authoring Skill ZIP does not match the published SHA-256");
}
if (!promptResponse.ok) throw new Error(`Could not retrieve the submission prompt: HTTP ${promptResponse.status}`);
const escapeHtml = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const prompt = escapeHtml(await promptResponse.text());
// Test Development Skill package (T-05/T-08): Test Authoring and Test Auditing skills in one immutable preview ZIP.
const testSkillVersion = "0.1.1";
const testSkillFile = `civita-test-development-v${testSkillVersion}.zip`;
const testSkillArchive = `https://raw.githubusercontent.com/civita-network/civita-skills/055ec692dbbaa51dde4a27b6394db4a2c4ed34f2/skills/test-development/distribution/${testSkillFile}`;
const testSkillChecksum = "069288b6e6ad2c5da7578075c95bccf681c977cd7d205559ddd15794169c7d84";
const testPromptSource = "https://raw.githubusercontent.com/civita-network/civita-skills/d15dd610b559b1c6036da74921e513681df595ba/skills/test-development/SUBMISSION_PROMPT.md";
const testCategoryGuide = `${submissionRepository}/blob/main/civita-test-contributions/README.md`;
const [testArchiveResponse, testPromptResponse] = await Promise.all([fetch(testSkillArchive), fetch(testPromptSource)]);
if (!testArchiveResponse.ok) throw new Error(`Could not retrieve the Test skill ZIP: HTTP ${testArchiveResponse.status}`);
if (createHash("sha256").update(Buffer.from(await testArchiveResponse.arrayBuffer())).digest("hex") !== testSkillChecksum) {
  throw new Error("Test Development Skill ZIP does not match the published SHA-256");
}
if (!testPromptResponse.ok) throw new Error(`Could not retrieve the Test submission prompt: HTTP ${testPromptResponse.status}`);
const testPrompt = escapeHtml(await testPromptResponse.text());
embedded = replaceOnce(embedded, '        <p class="description" id="description"></p>', `        <p class="description" id="description"></p>
        <p class="description geometry-standards-guidance">Geometry Standards is a controlled vocabulary of externally designated geometric configurations, each represented by exactly one existing generic geometry definition. The current CIVITA Geometry Authoring Skill supports the preparation and submission of new generic geometry types. A dedicated authoring and contribution workflow for geometry standards has yet to be established.</p>`);
embedded = replaceOnce(embedded, '            <button class="button" id="refresh" type="button">Refresh</button>', `            <button class="button geometry-action" id="geometry-skill-open" type="button" aria-haspopup="dialog" aria-controls="geometry-skill-dialog" hidden>Contribute a New Geometry</button>
            <button class="button test-action" id="test-skill-open" type="button" aria-haspopup="dialog" aria-controls="test-skill-dialog" hidden>Contribute a New Test</button>
            <button class="button" id="refresh" type="button">Refresh</button>`);
embedded = replaceOnce(embedded, "</body>", `  <dialog id="geometry-skill-dialog" aria-labelledby="geometry-skill-title" aria-describedby="geometry-skill-summary">
    <form class="geometry-dialog-layout" method="dialog">
      <div class="geometry-form-content" tabindex="0" aria-labelledby="geometry-skill-title" autofocus>
        <h2 id="geometry-skill-title">Contribute a New Geometry</h2>
        <p id="geometry-skill-summary">Vetted CIVITA scientific working group members can propose new generic geometry types. Prepare your candidate with the CIVITA Geometry Authoring Skill v${skillVersion} (public preview), then submit the contribution package through the private CIVITA contribution repository.</p>
        <ol class="geometry-skill-steps">
          <li>
            <h3>Check existing geometries</h3>
            <p>The <a href="/explore#geometry-library" target="_parent" data-geometry-library>Generic Geometry Library</a> defines geometry types, independent parameters, coordinate conventions, and geometric constraints. The <a href="/explore#geometry-standards" target="_parent" data-geometry-library>Geometry Standards</a> vocabulary maps externally designated configurations, such as AASHTO beams, to those definitions. Inspect both resources and propose a new generic geometry only when existing parametrized definitions cannot adequately represent your configuration.</p>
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
      </div>
      <div class="geometry-controls">
        <button class="button" type="submit">Close</button>
      </div>
    </form>
  </dialog>
  <dialog id="test-skill-dialog" aria-labelledby="test-skill-title" aria-describedby="test-skill-summary">
    <form class="geometry-dialog-layout" method="dialog">
      <div class="geometry-form-content" tabindex="0" aria-labelledby="test-skill-title" autofocus>
        <h2 id="test-skill-title">Contribute a New Test</h2>
        <p id="test-skill-summary">Vetted CIVITA scientific working group members can propose new canonical test types for the Tests entity. Prepare your candidate with the CIVITA Test Development Skill v${testSkillVersion} (public preview), then submit the contribution package through the private CIVITA contribution repository.</p>
        <ol class="geometry-skill-steps">
          <li>
            <h3>Check existing test types</h3>
            <p>The <a href="/explore#test_types" target="_parent" data-test-library>Test Types</a> vocabulary lists the approved canonical test types, with their definitions, aliases, parameters, applicable standards and illustrations. Propose a new test type only when no approved type, alias or parameter value adequately represents your experimental test.</p>
          </li>
          <li>
            <h3>Prepare the Test contribution</h3>
            <p>The skill ZIP contains two independently executable skills with their references, templates and the authoritative Tests resources. Use the <strong>Test Authoring Skill</strong> with a capable AI environment to develop the scientific definition, parameters, standards, examples and the illustration that follows the CIVITA Test Figure Design Standard, and to package the candidate. Explicitly confirm each consequential scientific decision.</p>
            <p>An independent review with the <strong>Test Auditing Skill</strong>, preferably in a separate session, is optional and recommended. Resolve its findings with the Test Authoring Skill, which produces a revised, newly numbered ZIP. Environments differ in their ability to extract and create ZIPs, compile figures and run the official validators; the skills disclose missing capabilities.</p>
            <div class="geometry-references">
              <a class="button geometry-primary" id="test-skill-download" href="${testSkillArchive}" download="${testSkillFile}" target="_blank" rel="noopener noreferrer">Download Test Development Skill</a>
              <a href="https://github.com/civita-network/civita-skills/tree/main/skills/test-development" target="_blank" rel="noopener noreferrer">Skill documentation</a>
            </div>
          </li>
          <li>
            <h3>Review the Test contribution ZIP</h3>
            <p>The Test Authoring Skill names the candidate <code>&lt;lastname&gt;_&lt;YYYY&gt;_&lt;MM&gt;_&lt;DD&gt;_&lt;n&gt;_&lt;test_name&gt;.zip</code>, for example <code>researcher_2026_12_27_1_example_test_type.zip</code>. Inspect every file before authorizing submission: the scientific definition and decisions, <code>INTERACTION.md</code>, the machine-readable fragments, the figure files and, if you ran an audit, the audit resolution and report copy. Neither an audit nor a verbatim transcript is required.</p>
            <p>All authorized collaborators of the private repository can inspect and download submitted packages. Confirm you have permission to share every file and remove anything that cannot be shared with the group before authorizing the final ZIP.</p>
          </li>
          <li>
            <h3>Obtain repository access</h3>
            <p>Vetted CIVITA scientific working group members are invited as outside collaborators with Write permission limited to the private <code>civita-contributions</code> repository. If you need access, email <a href="mailto:contact@civita.network">contact@civita.network</a>.</p>
          </li>
          <li>
            <h3>Submit the Test contribution ZIP</h3>
            <h4>AI-assisted submission (recommended)</h4>
            <p>Give the completed contribution ZIP and companion prompt to an AI coding agent with access to the files and an authenticated GitHub environment. Review and explicitly authorize the proposed submission before the agent uploads the ZIP or opens a pull request.</p>
            <button class="button" type="button" id="test-prompt-copy">Copy GitHub Submission Prompt</button>
            <textarea id="test-submission-prompt" aria-label="GitHub submission prompt" readonly hidden>${testPrompt}</textarea>
            <p id="test-prompt-status" role="status"></p>
            <h4>Manual submission</h4>
            <p>Follow the <a href="${contributionGuide}" target="_blank" rel="noopener noreferrer">manual GitHub submission guide</a> and submit one unchanged ZIP to <a href="${submissionRepository}" target="_blank" rel="noopener noreferrer">civita-contributions</a> in <code>civita-test-contributions/submissions/</code>. The <a href="${testCategoryGuide}" target="_blank" rel="noopener noreferrer">Tests category requirements</a> list the package contents.</p>
          </li>
          <li>
            <h3>Verify administrative acceptance</h3>
            <p>GitHub Actions runs the common administrative checks and the Test validator for the submission directory. Open the pull request’s Checks tab for the result and follow the <a href="${contributionGuide}#troubleshoot-validation" target="_blank" rel="noopener noreferrer">validation troubleshooting instructions</a> for failures. A designated CIVITA maintainer verifies the exact submitted commit with trusted code and merges manually. The merge acknowledges receipt and archival only; scientific review and approval follow separately.</p>
          </li>
        </ol>
      </div>
      <div class="geometry-controls">
        <button class="button" type="submit">Close</button>
      </div>
    </form>
  </dialog>
  <script src="./resource-links.js"></script>
  <script type="module" src="./geometry-skill.mjs"></script>
  <script type="module" src="./tests-skill.mjs"></script>
</body>`);
// BI-F19 (CIVITA-ADR-EDB-0018): Boundary Interface development resources on the Boundary Interface Types page,
// presented like the Geometry and Test Skill dialogs above, which are unchanged.
const boundaryInterfaceDocuments = await Promise.all(boundaryInterfaceResources.map(async resource => {
  const response = await fetch(boundaryInterfaceRawUrl(resource.file));
  if (!response.ok) throw new Error(`Could not retrieve ${resource.file}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== resource.sha256) {
    throw new Error(`${resource.file} does not match the published SHA-256`);
  }
  return renderResource(bytes.toString("utf8"));
}));
embedded = replaceOnce(embedded, '            <button class="button test-action" id="test-skill-open" type="button" aria-haspopup="dialog" aria-controls="test-skill-dialog" hidden>Contribute a New Test</button>', `            <button class="button test-action" id="test-skill-open" type="button" aria-haspopup="dialog" aria-controls="test-skill-dialog" hidden>Contribute a New Test</button>
            <button class="button boundary-interface-action" id="boundary-interface-resources-open" type="button" aria-haspopup="dialog" aria-controls="boundary-interface-resources-dialog" hidden>Development Resources</button>`);
embedded = replaceOnce(embedded, '  <script src="./resource-links.js"></script>', `${boundaryInterfaceDialog(boundaryInterfaceDocuments)}
  <script src="./resource-links.js"></script>`);
embedded = replaceOnce(embedded, '  <script type="module" src="./tests-skill.mjs"></script>', `  <script type="module" src="./tests-skill.mjs"></script>
  <script type="module" src="./boundary-interface-resources.mjs"></script>`);
embedded = replaceOnce(embedded, "<!doctype html>", `<!doctype html>
<!-- Generated by scripts/sync-civita-browser.mjs from civita-network/civita-browser@${revision}. -->`);

const output = new URL("../public/civita-browser/", import.meta.url);
await Promise.all([
  writeFile(new URL("index.html", output), embedded.trimEnd() + "\n"),
  writeFile(new URL("LICENSE", output), license),
]);
