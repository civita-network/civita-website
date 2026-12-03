# Geometry contribution operations

See the [contributor workflow](contribution-integration.md). Production submission intake remains disabled with `GEOMETRY_SUBMISSIONS_ENABLED=0`. The operations below describe the implemented workflow and the prerequisites for separate activation.

## Validator provenance

The website pins the authoritative [civita-schema geometry specifications](https://github.com/civita-network/civita-schema) in [specification.json](../src/lib/geometry-submissions/upstream/specification.json). The [sync script](../scripts/sync-geometry-spec.mjs) wraps the unchanged geometry definitions in a Draft 2020-12 candidate schema and copies the authoritative validation module. Intake uses its structure and definition semantics checks, including `integer` and `<=`. The pinned geometry files match the versions distributed in the skill v0.2.0 preview. The skill's bundled procedure also tests both libraries and representative instances. Website intake checks the candidate definition and records reported evidence for human review.

When updating the approved scientific revision, run `node scripts/sync-geometry-spec.mjs <full-civita-schema-commit>` and inspect the generated changes. Run `npm test`, lint and the production build before publishing. On a proxied Codex Cloud computer use Node.js 24 with `NODE_USE_ENV_PROXY=1` for the sync command.

## Archive formats and limits

| Component | Limit or rule |
| --- | --- |
| Multipart request | 4 MB, below the Vercel 4.5 MB request cap |
| ZIP | 3.8 MB compressed, 20 MB expanded, up to 128 entries |
| Geometry JSON and TikZ | 128 KB and 256 KB respectively |
| Evidence | 2 MB for `INTERACTION.md` and 512 KB for `REPORT.md` |
| Additional files | Up to 8 MB each, with a 256 KB cap for the shared style |
| Supporting files | `inputs/` and `validation/` accept UTF-8 TXT, MD, LOG, CSV, JSON and TEX, and PDF, SVG, PNG, JPEG, WebP and TIFF |

Use a regular, single-volume ZIP with stored or deflated entries. The intake checks local and directory headers, paths, overlapping entries, declared and actual lengths, CRC-32, and supported file formats. Links, devices, encryption, nested archives and unexpected root entries are rejected. The server reads entries within bounds in memory, keeps the original ZIP, and does not extract to the filesystem. Reviewers should handle the archive as untrusted material in their review environment.

## Enable intake after separate approval

1. Complete the outstanding Stage A checks and obtain the required approvals for activation. Keep public registration and production authentication settings at their approved values.
2. Confirm `civita-network/civita-geometry-contributions` is private, has an initialized `main` branch, and restricts access to the review team. Use a dedicated fine-grained GitHub token scoped to that repository with **Contents: read and write**, **Issues: read and write**, and **Metadata: read**.
3. Confirm the existing Upstash HTTPS REST database supports `EVAL` and has the approved write token. The shared intake limiter counts **Check ZIP** and **Submit Geometry** toward six requests per trusted client and sixty site-wide per hour. Missing trusted ingress information or a limiter failure blocks the request.
4. Configure the approved server-only Vercel Production variables. Keep the enable flag at `0` until separately authorized.

   | Variable | Purpose |
   | --- | --- |
   | `GEOMETRY_GITHUB_TOKEN` | Private review repository scope |
   | `GEOMETRY_RATE_LIMIT_URL` | Upstash HTTPS REST endpoint |
   | `GEOMETRY_RATE_LIMIT_TOKEN` | Upstash REST write token |
   | `GEOMETRY_RATE_LIMIT_SECRET` | At least 32 characters for pseudonymized client keys |
   | `GEOMETRY_SUBMISSIONS_ENABLED` | `0` until authorized activation |

## Proposed end-to-end acceptance checks

1. On an isolated local website, verify signed-out browsing and the disabled **Suggest New Geometry** button. With authorized access and intake disabled, verify the dialog permits local checks, submits zero requests containing the ZIP, and keeps **Submit Geometry** disabled.
2. On disposable infrastructure with intake enabled, run the v0.2.0 fixture through **Check ZIP**, then confirm the acknowledgment and submit. Verify an incomplete-evidence case shows warnings, and a malformed, unsafe or scientifically invalid candidate produces an error before storage.
3. Only after separate production approval, repeat with a designated account, the [synthetic fixture](../tests/fixtures/geometry/README.md), and synthetic contact details. Confirm a `SUB-GEO` identifier, an original ZIP with matching SHA-256, the manifest and one issue in the private review repository. Verify contact details and comments appear only in the issue and authoritative branches are unchanged.
4. Exercise an expired or unverified session and limiter failure in the isolated environment. Simulate a lost GitHub response after a write and confirm one review issue. If issue creation fails after storage, verify the stored ID is returned for maintainer reconciliation. Use that ID to locate the package and check for an existing issue before creating the review issue manually.
