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

## Retry and reconciliation

The browser sends an `Idempotency-Key` with a version 4 UUID in the existing `SUB-GEO-<year>-<uuid>` format. The website keeps original packages and scientific manifests under `pending/<id>/`. A separate operational record, `review-state/<id>.json`, contains the review phase and a keyed fingerprint of the input ZIP filename and SHA-256, acknowledged terms, and normalized optional details. The record contains no raw contact data, comments or account identifiers. The original scientific validation and acknowledgment stay in the manifest on retry.

The ZIP, manifest and initial operational record are committed together. The intake reads the repository at the exact parent commit of each proposed write and updates `main` without force. Concurrent requests recheck the winning commit. An exact match can resume review setup or return the original receipt. A changed ZIP or changed details return HTTP 409. An unconfirmed write returns HTTP 503 with the same ID. A subsequent request with that ID can locate the package even if both the original write response and confirmation lookup were lost.

The review phases are:

- `ready` allows one requester to claim the issue creation step with a non-forced Git update.
- `creating` records a durable claim by one requester. Only its owner sends the issue creation request. A definitive GitHub rejection releases the claim for a retry. A timeout, disconnection or ambiguous server response leaves the claim in place. A retry reconciles without sending a second creation request, as described below.
- `complete` holds the confirmed issue number. An exact retry returns the existing receipt regardless of whether the issue has subsequently been closed.

### Review issue identity

The first line of every review issue body is a versioned, machine-readable marker:

```
<!-- civita-geometry-submission:v1 {"id":"SUB-GEO-…","package":"pending/SUB-GEO-…/<archive filename>","sha256":"<ZIP SHA-256>"} -->
```

It is invisible in the rendered issue. **Reviewers may edit the title, labels, and the rest of the body, but must keep the first line unchanged.** Reconciliation never uses the title. Contributor-supplied comments appear later in the body, so they cannot supply a marker.

When a retry finds the claim in `creating`, reconciliation does the following:

1. It reads `pending/<id>/submission.json` at the current head. The manifest must carry the submission ID and the original ZIP filename and SHA-256, and the ZIP must exist at `pending/<id>/<archive filename>`.
2. It lists open and closed issues updated since shortly before the submission, at most 400, and reads only first-line markers.
3. It associates the submission with an issue only when exactly one marker names this ID **and** its package path and checksum equal the stored manifest. It then records `complete` with that issue number.
4. In every other case, the claim stays in `creating`, the request returns HTTP 503 with the ID, and no issue is created. That covers a marker naming this ID with a different package or checksum, more than one marker naming this ID, a damaged or missing package, a listing that cannot be read, and more than 400 candidate issues.

### Maintainer reconciliation

GitHub issue creation and Git updates are separate operations. If an interrupted attempt leaves `creating` and a retry still cannot find the issue, the maintainer uses the ID to locate the package and review state. Check the full private issue history and available request evidence. Record the existing issue as `complete` if found, after confirming that its first-line marker names the ID, the package path `pending/<id>/<archive filename>`, and the SHA-256 in `submission.json`. Restore a missing or edited marker in that issue before recording it. If several issues carry a marker matching the ID, package path and SHA-256, keep the earliest-created one whose body follows the website template, close the others as duplicates, and remove their markers. Do not identify the website-created issue by its GitHub author; the token's account may also create issues manually. The [activation runbook, step 8.7](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication-activation.md) gives the full procedure. Restore `ready` only after confirming the original request finished without creating an issue. An empty or failed listing alone is insufficient. Preserve the fingerprint and original contribution files during reconciliation.

Keep `GEOMETRY_RATE_LIMIT_SECRET` stable while retries may be needed because it also keys the input fingerprint. Schedule an authorized rotation after unresolved attempts have been reconciled. A retry after the terms change or the key rotates can require maintainer reconciliation. Keep the original manifest and its review state available to preserve retry behavior.

## Enable intake after separate approval

1. The initial pilot is restricted to the shared development account under [CIVITA-ADR-WEB-0002](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-WEB-0002-restricted-geometry-contribution-pilot.md). Stage A Tests 11 and 12 must pass before activation; Tests 7, 8 and 13 are deferred for the pilot and remain outstanding before broader authenticated access. Keep public registration and production authentication settings at their approved values. The [activation runbook, step 8](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication-activation.md) is the authoritative procedure.
2. Confirm `civita-network/civita-geometry-contributions` is private, has an initialized `main` branch, and restricts access to the review team. Use a dedicated fine-grained GitHub token scoped to that repository with **Contents: read and write**, **Issues: read and write**, and **Metadata: read**.
3. Confirm the existing Upstash HTTPS REST database supports `EVAL` and has the approved write token. The shared intake limiter counts **Check ZIP** and **Submit Geometry** toward six requests per trusted client and sixty site-wide per hour. Missing trusted ingress information or a limiter failure blocks the request.
4. Configure the approved server-only Vercel Production variables. Keep the enable flag at `0` until separately authorized. Check ZIP and Submit Geometry share the limiter budget, and intake answers HTTP 503 before the limiter while disabled.

   | Variable | Purpose |
   | --- | --- |
   | `GEOMETRY_GITHUB_TOKEN` | Private review repository scope |
   | `GEOMETRY_RATE_LIMIT_URL` | Upstash HTTPS REST endpoint |
   | `GEOMETRY_RATE_LIMIT_TOKEN` | Upstash REST write token |
   | `GEOMETRY_RATE_LIMIT_SECRET` | At least 32 characters for pseudonymized client keys and submission fingerprints |
   | `GEOMETRY_SUBMISSIONS_ENABLED` | `0` until authorized activation |

## Proposed end-to-end acceptance checks

1. On an isolated local website, verify signed-out browsing and the disabled **Suggest New Geometry** button. With authorized access and intake disabled, verify the dialog permits local checks, submits zero requests containing the ZIP, and keeps **Submit Geometry** disabled.
2. On disposable infrastructure with intake enabled, run the v0.2.0 fixture through **Check ZIP**, then confirm the acknowledgment and submit. Verify an incomplete-evidence case shows warnings, and a malformed, unsafe or scientifically invalid candidate produces an error before storage.
3. Only after separate production approval, repeat with the shared development account, the [synthetic fixture](../tests/fixtures/geometry/README.md), and synthetic contact details. Confirm a `SUB-GEO` identifier, an original ZIP with matching SHA-256, the manifest and one issue in the private review repository. Verify contact details and comments appear only in the issue and authoritative branches are unchanged.
4. Exercise an expired or unverified session and limiter failure in the isolated environment. Simulate lost GitHub write and lookup responses, then retry the same ID and confirm one package and one review issue. Verify that concurrent retries converge, changed ZIPs or details return a conflict, and issue setup failures preserve the ID for reconciliation.
