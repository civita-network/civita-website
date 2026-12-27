# Geometry Library contributions

Detailed public contributor guidance lives in **Contribute a New Geometry** in the [Generic Geometry Library](https://civita.network/explore#geometry-library). The Website owns this dialog and the standardized library guidance. Run `node scripts/sync-civita-browser.mjs <full Browser commit SHA>` to regenerate the embedded snapshot. The generator pins the immutable skill ZIP and companion prompt revisions and checks the published ZIP checksum at synchronization. The [Contribute page](https://civita.network/contribute) directs contributors to the library.

Vetted working group members submit the unchanged contribution ZIP to `civita-geometry-contributions/submissions/` by pull request in the [private unified contribution archive](https://github.com/civita-network/civita-contributions). Its [manual GitHub submission guide](https://github.com/civita-network/civita-contributions/blob/main/CONTRIBUTING.md) covers the common procedure. A designated maintainer verifies the submission and merges for archival. Scientific review and approval, authoritative integration, and formal release follow separate workflows.

## Tests contributions

Detailed public contributor guidance for new canonical test types lives in **Contribute a New Test** on the [Tests](https://civita.network/explore#tests) page of the embedded Browser. The same generator owns this dialog and pins the immutable Test Development Skill ZIP (Test Authoring and Test Auditing skills), its checksum and the companion GitHub submission prompt from [civita-skills](https://github.com/civita-network/civita-skills/tree/main/skills/test-development). `public/civita-browser/tests-skill.mjs` controls the dialog. Vetted working group members submit the unchanged candidate ZIP to `civita-test-contributions/submissions/` in the private archive, where the Test validator runs after the common checks. An independent audit is optional. Archival is not scientific approval.

The notes below preserve the former website intake evidence and runbook. The website no longer exposes its forms or accepts the old requests.

## Historical website workflow

The Geometry Library is public. The website verifies contribution access before opening **Suggest New Geometry** in the embedded Browser. The standalone Browser continues to serve public scientific browsing. The website owns the dialog and generates its markup with `scripts/sync-civita-browser.mjs`. [Website contribution principles](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-WEB-0001-contribution-principles.md) · [GA-16 package decision](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-INF-0006-geometry-contribution-and-skill-distribution-packages.md)

## Prepare and check a candidate

1. Download the [Geometry Authoring Skill v0.2.0 preview](https://github.com/civita-network/civita-skills/tree/1f0c3852570e58cc4852c40e671b43ba85d93862/skills/geometry-authoring) from the Geometry Library. Its control opens a short usage guide with the download action, distinguishing the skill ZIP from the contribution ZIP; without scripting it links directly to the official ZIP. Prepare one `civita_geometry_<geometry_name>.zip`. Review every entry, including `INTERACTION.md` and `inputs/`, and remove confidential or unauthorized material before uploading.
2. Sign in with a verified email. The dialog requires the `candidate_contributions` scope confirmed by `GET /api/contributions/access`. The website independently verifies access for each server check and submission.
3. Select the ZIP and choose **Check ZIP**. With intake enabled, the website receives only the archive for validation. It reports ZIP and schema errors, definition semantics, and evidence warnings separately. With intake disabled, the filename, compressed size and header are checked on the device.
4. Optionally enter contact details or comments. Before submitting, confirm the existing acknowledgment.

   > By submitting this contribution, I confirm that I am authorized to share the submitted material and that it may be reviewed and, if accepted, published in the relevant CIVITA GitHub repository under its applicable license. I understand that submission does not guarantee acceptance.

   The dialog links to the [CIVITA Licensing Policy](https://github.com/civita-network/civita/blob/main/LICENSING.md) and the [Contribution Guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).

5. **Submit Geometry** validates a new candidate on the server. Successful intake returns the candidate ID and pending scientific review status after the ZIP and private review issue have been confirmed.

## Validation and evidence

The four required root files are `geometry.json`, `geometry.tex`, `INTERACTION.md` and `REPORT.md`. Optional root files are `geometry.pdf`, `geometry.svg` and the official `civita_geometry_style.tex`. Supporting files belong in `inputs/` and `validation/`. [Archive formats and limits](geometry-submissions.md#archive-formats-and-limits)

The website uses the authoritative candidate schema and definition semantics from the pinned `civita-schema` revision. It checks the proposed name, provisional identifier, version, expected figure path and any supplied shared style. It records evidence gaps, such as a missing style or verification logs or an incomplete, failed or unclear validation status in `REPORT.md`. Reports remain human-readable. Reported outcomes and evidence files require reviewer assessment, including the skill's instance checks, compilation, graphical inspection, and scientific interpretation. The website treats all archive contents as data and performs no script execution, LaTeX compilation, or figure rendering. [Pinned specification](../src/lib/geometry-submissions/upstream/specification.json)

## Private storage and review

The original ZIP and `submission.json` are written together under `pending/<submission id>/` in the private `civita-network/civita-geometry-contributions` repository. The record includes the `SUB-GEO-<year>-<uuid>` identifier, timestamp, ZIP filename, SHA-256, sizes, entry inventory summary, validator revision, validation results and licensing acknowledgment. Source contents stay in the ZIP. The website returns and logs no transcript or original input contents, and excludes supporting-file names from the separate metadata.

Optional contact details and comments are recorded only in the private review issue, apart from the ZIP and the Git manifest. Authenticated account UUIDs and account emails are excluded from the workflow's records. The submitted ZIP is preserved byte-for-byte, so removing confidential content before upload remains the contributor's responsibility.

The private issue links to the ZIP and technical metadata. Its first line is a hidden, machine-readable marker of the submission ID, package path, and ZIP SHA-256 that retries use to recognize the issue; reviewers may retitle the issue but must keep that line. [Review issue identity](geometry-submissions.md#review-issue-identity) Reviewers inspect the submitted evidence, assess scientific and figure consistency, confirm contribution rights, and request revisions as needed. Approved material enters the authoritative library through the existing GitHub review process and receives its definitive scientific identifiers there. Website intake writes only to the private review repository.

Before sending the first submission request, the browser creates a random submission ID. It keeps only that ID in the current tab’s session storage until a receipt is confirmed. After an interruption, retry in the same tab. After a refresh or navigation, reselect the original ZIP, reenter the same optional details, and confirm the acknowledgment again. An exact retry returns or completes the original submission. Reusing an ID with a different ZIP or different details returns a conflict.

If the result remains unconfirmed or the original tab is no longer available, send the maintainer the displayed submission ID before starting another attempt. The browser does not retain the ZIP or the optional details in session storage. [Operations and acceptance checks](geometry-submissions.md#retry-and-reconciliation)

## Activation and verification

Production intake stays disabled with `GEOMETRY_SUBMISSIONS_ENABLED=0`. Server checks and submissions share the intake gate and rate limiter. Complete the outstanding Stage A authentication verification before broader authenticated contribution use. Enabling intake requires separate maintainer approval and the existing private-repository and Upstash settings. [Stage A evidence](https://github.com/civita-network/civita-project-management/blob/main/workstreams/08-digital-infrastructure-and-integration.md#stage-a-authentication-verification)

`npm test` exercises the ZIP, authorization and storage path with mocks. `tests/e2e/geometry-access.mjs` exercises the dialog with stubbed access in a local website. `tests/e2e/geometry-contribution.mjs` adds disposable Supabase coverage. The [v0.2.0 fixture notes](../tests/fixtures/geometry/README.md) describe the representative archive.
