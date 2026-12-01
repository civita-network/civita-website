# Geometry contribution operations

The Explore Geometry Library opens an authoring-independent form. It accepts
one geometry definition and one LaTeX/TikZ source, with an optional compiled PDF
and optional PDF, PNG, or JPEG sketch. Contributors can prepare the same files
manually, with an AI assistant, or with other tools. The website never compiles
or renders uploaded files. Automated intake checks leave the figure's design and
scientific suitability for review.

## Validation provenance

The website pins [civita-schema](https://github.com/civita-network/civita-schema)
in `src/lib/geometry-submissions/upstream/specification.json`. The
[sync script](../scripts/sync-geometry-spec.mjs) builds a Draft 2020-12 schema
from upstream `$defs/geometry` and its referenced definitions. It removes only
the requirement to supply `geometry_type_id` and `reference_system.figure`.
When supplied, those fields must still satisfy their authoritative rules.
The server runs the unchanged upstream `validateLibrarySemantics` on a
single-entry view, using the upstream global conventions. An omitted ID gets
an internal placeholder for this check. It never appears in stored JSON.
Intake does not run the upstream repository figure-existence checks.

When an upstream revision is approved for intake, run
`node scripts/sync-geometry-spec.mjs <full-civita-schema-commit>` and review
the generated changes. Run `npm test`, lint, type checking, and the production
build before publishing. On proxied Codex Cloud use Node 24 with
`NODE_USE_ENV_PROXY=1` for the sync command. The fixture is the upstream prism
geometry, using its MIT JSON definition and CC0 figure files.

The browser checks required fields, email format, naming, file extensions and
sizes, JSON syntax, and the name match before uploading. The server independently
checks these plus structure, semantic rules, filenames, and basic file
signatures. The form limits the combined files to 3.8 MB and the API caps the
entire multipart request at 4 MB, below Vercel's 4.5 MB body limit. File caps
are 128 KB for JSON, 256 KB for TeX, and 2 MB each for PDF and sketch.
Figure files remain untrusted even after the format checks.

## Enable production submissions

1. Create or confirm **civita-network/civita-geometry-contributions** as a
   **private** GitHub repository. Initialize its default `main` branch, for
   example with a README. Keep access limited to the review team and restrict
   visibility changes. The API checks the repository identity, private
   visibility, and default branch before uploading. The repository must allow
   the dedicated writer to update `main` through GitHub's Git Data API.
2. Create a fine-grained GitHub token for a dedicated authorized writer.
   Select the `civita-network` owner and **only** the contribution repository.
   Grant **Contents: Read and write** and the required **Metadata: Read-only**.
   Obtain organization approval if needed and set an expiry. Do not give the
   credential access to the website or scientific repositories.
3. Provision a dedicated Upstash Redis database. Confirm the REST endpoint
   supports `EVAL` with the database's write token. The application uses
   atomic counters for six requests per trusted Vercel client IP and
   sixty requests across the service per hour. IP addresses are HMACed before
   becoming short-lived Redis keys. Missing trusted ingress information or a
   Redis failure blocks submissions.
4. In the CIVITA website Vercel project, set the following **server-only**
   variables for **Production**. Keep Preview and Development disabled.

   | Variable | Value |
   | --- | --- |
   | `GEOMETRY_GITHUB_TOKEN` | Fine-grained GitHub token from step 2 |
   | `GEOMETRY_RATE_LIMIT_URL` | Upstash HTTPS REST URL at the database's `.upstash.io` host |
   | `GEOMETRY_RATE_LIMIT_TOKEN` | Upstash REST write token |
   | `GEOMETRY_RATE_LIMIT_SECRET` | Random secret with at least 32 characters, for example generated with `openssl rand -hex 32` |
   | `GEOMETRY_SUBMISSIONS_ENABLED` | Set to `1` once storage and abuse protection are configured |

5. Redeploy Production to load the variables. Verify the form at
   `https://civita.network/explore#geometry-library`. The API accepts
   same-origin submissions for `https://civita.network`. A positive
   availability response means the required settings are present. Actual
   storage is confirmed only after a successful submission. Disable intake
   by removing the enable flag and redeploying if a dependency becomes unsafe.

## Pending packages and manual test

Each submission gets an independent `SUB-GEO-<UTC year>-<UUID>` directory
under `pending/`. One non-forced reference update publishes a Git commit
with the complete package. Concurrent updates retry against the newer
branch tip. Original files are stored byte-for-byte at `geometry.json`,
`geometry.tex`, optional `geometry.pdf`, and optional `sketch.<extension>`.
`submission.json` records the ID, UTC timestamp, pending status, proposed
name, contributor name/email, optional comments, scientific versions and
revision, structural and semantic validation outcomes, pending review checks,
and each upload's original filename, size, and SHA-256 checksum.

Once enabled, use the ordinary public form with synthetic contributor details,
the individual `prism` geometry JSON, and the upstream `prism.tex`. Verify
the on-screen identifier and pending status match a single private commit
containing the complete package. A reviewer can remove the test directory
without touching any scientific repository. Git history retains previous
versions, so use only synthetic personal information for this test and handle
retention or erasure under the organization's private-repository policy.
