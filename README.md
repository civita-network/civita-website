# CIVITA website

CIVITA is the Computational Infrastructure for Validation, Integration,
Testing, and Assessment of Concrete Computational Frameworks. This project
contains the public website foundation, built with the Next.js App Router,
TypeScript, and Tailwind CSS.

## Local development

Use Node.js 22.12 or later and npm. From this directory, run:

```sh
npm ci
npm run dev
```

Open [the local website](http://localhost:3000). Run `npm run lint` and
`npm run build` to check the project. Use `npm start` to serve a production build.

## Explore and CIVITA Browser

[`civita-network/civita-browser/civita-browser.html`](https://github.com/civita-network/civita-browser/blob/main/civita-browser.html)
is the authoritative application. Make Browser changes in that repository.
The website's `/explore` page embeds a generated snapshot in a same-origin
iframe so the Browser's styles and vanilla JavaScript run independently of
the website layout. The generator hides the standalone wordmark in the
embedded view and adds a hook for the website's resource fragments. The
navigation toggle and the Browser's resource retrieval and rendering are
preserved. Scientific JSON is always retrieved from its source repositories
at runtime.

To update the website, review the approved Browser revision and run:

```sh
node scripts/sync-civita-browser.mjs <full-browser-commit-sha>
```

In a proxied Codex Cloud environment, run the command with
`NODE_USE_ENV_PROXY=1` and Node.js 24. The script downloads the pinned HTML
and license and records the revision in the generated HTML. Commit the
generated files in `public/civita-browser/` after reviewing the diff and
testing the integration. Vercel deploys them with the website without a
build-time dependency on the Browser repository. Test the original
standalone HTML as part of each Browser update.

`/explore` and `/explore#overview` open the Browser Overview
(CIVITA-ADR-INF-0007), which is also shown for unknown resource fragments.
Direct links use the Browser's resource IDs, for example
`/explore#geometry-standards` or `/explore#material-batches`.
Selecting another resource updates the fragment and keeps Back and Forward
available.

With the website running, `node tests/e2e/browser-overview.mjs` checks the
Overview's approved heading, sections and order, its navigation, deep links,
reloads, history, the unknown-resource fallback and narrow layouts, and that the
snapshot records a full Browser commit SHA (set `CIVITA_TEST_BROWSER_REVISION`
to require a specific one). `node tests/e2e/reinforcement-library.mjs` checks
the Reinforcement Library, its figures, and Bar Designations against the
current `civita-schema` JSON. `node tests/e2e/reinforcement-components.mjs`
checks the Experimental Database Reinforcement Components entity, its
Reinforcement Library reference, and Reinforcement Layouts membership constraints,
Specimens manufacturing rules and structural forms, related links, deep links, history, and narrow layouts against
the current schema JSON. `node tests/e2e/tests-entity.mjs` checks the draft Tests entity, its 14 properties, nested conditioning stages, units, the development notice, related links limited to published resources, the published Test Types vocabulary (CIVITA-ADR-EDB-0015: reached from Tests and by direct link, with its definition, aliases and ambiguity flags, schema definition, standards with titles and status, scientific documentation and illustration), the published Conditioning Types and Conditioning Purposes vocabularies (CIVITA-ADR-EDB-0016: reached from Tests and by direct link, with every type's definition, aliases, parameters and values, typical purposes and applicable standards, the conditioning standards catalogue, and the nine purposes), deep links, history and narrow layouts against the current schema JSON. `node tests/e2e/boundary-interfaces-entity.mjs` checks the draft Boundary Interfaces entity (CIVITA-ADR-EDB-0014): its scientific definition, seven common properties, identifier patterns, draft metadata, the development notice, the GitHub source link, the related Tests link, the published Boundary Interface Types vocabulary (CIVITA-ADR-EDB-0018, BI-T07: listed under its entity and reached by direct link, with the platen definition, companion documentation and adopted illustration at the resolved commit, the accepted SVG checksum and the rendered caption), deep links, history, other Experimental Database resources and narrow layouts against the current schema JSON. `node tests/e2e/experimental-database-organization.mjs` checks the entity-centered Experimental Database organization (CIVITA-ADR-INF-0008): entities in the order of `database_hierarchy.json`, each with the published vocabularies its schema references, the Overview section, the Database Hierarchy page, unchanged Global Resources, entity pages, every previously published resource fragment, vocabulary deep links, reloads, history, unknown and unpublished fragments and narrow layouts. `node tests/e2e/units-library.mjs` checks Units, the CIVITA-wide Units Library (CIVITA-ADR-0017), under Global Resources → Controlled Vocabularies: every identifier in authoritative order, its metadata and notice, the GitHub source and document links at the resolved civita-schema commit, search, the identifier filter, the `#units` deep link, and desktop, 390 px and 360 px layouts without overflow, against the current civita-schema JSON. `node tests/e2e/loading-histories-entity.mjs` checks the draft Loading Histories entity (CIVITA-ADR-EDB-0021). It covers the development notice, the properties, the twelve controlled vocabularies with every authoritative term, related entities, the representative synthetic records (a force and a feedback-loop CMOD target in separate panels), and the interactive illustration of the nine temporal parametrizations, which imports the schema repository's temporal module once at a resolved commit. It also checks the envelope drawing of two million cycles and its zoomed resolution, the governing (filled) and overridden (open) markers at an interstage boundary (LH-R09.11, LH-F25), and incoming ownership at the terminal-equivalent coordinate of a repeated sequence (LH-R15), at desktop and 390 px without overflow. `node tests/e2e/measurement-devices-entity.mjs` checks the draft Measurement Devices entity (CIVITA-ADR-EDB-0022): its definition, eight common properties with required and optional status, the `DEV` identifier pattern, the development notice, the GitHub source link, its vocabularies and related entities, and the Measurement Device Types vocabulary with every one of the 18 approved definitions and the five type-specific parameters with their physical dimensions, canonical units and strictly positive bounds, plus deep links, reloads and history at desktop, 390 px and 360 px without overflow, against the current schema JSON. `node tests/e2e/data-entity.mjs` checks the draft Data entity (CIVITA-ADR-EDB-0023, Phase I): its development notice, properties, seven vocabularies in schema order, related entities, the sixteen synthetic records DAT-R01 to DAT-R16 evaluated in the browser by the shared Data module without a failed check, a Data vocabulary deep link and, once it exists on civita-schema `main`, the Physical Quantities Library page, at desktop and 390 px without overflow, against the current schema JSON. All ten use the following settings. Set `CIVITA_TEST_WEBSITE_URL` to test another
deployment. In a proxied environment, also set `CIVITA_TEST_USE_FETCH_PROXY=1`.
If the environment cannot reach the GitHub API, set `CIVITA_TEST_SCHEMA_REVISION`
to the current `civita-schema` `main` SHA.

## Working Group roster

Maintain the authoritative roster in [`civita-documentation/working_group.tex`](https://github.com/civita-network/civita-documentation/blob/main/working_group.tex).
Push Overleaf edits to the documentation repository's `main` branch before
synchronizing the website. The **Sync Working Group roster** workflow runs
daily at 06:00 UTC. You can also run it manually from the website repository's
**Actions** tab on `main`.

The About page reads the generated `src/data/working-group.json`. Update the
LaTeX source for roster edits. The website displays member names, affiliations,
and countries and omits email addresses. The JSON records the source commit
used for the last roster update.

After `npm ci`, run `node scripts/sync-working-group.mjs` to sync locally or
`npm test` to run the offline tests. Invalid rows, duplicate names, and
reductions of more than 20% fail synchronization and preserve the existing
roster.

## Website access and Geometry contributions

Scientific resources are publicly available. Website account and Geometry intake routes are suspended in code. The old runtime flags cannot reactivate them. The [retained account design](docs/authentication.md) and [ZIP operations](docs/geometry-submissions.md) document the earlier implementation.

The [Generic Geometry Library](https://civita.network/explore#geometry-library) provides the **Contribute a New Geometry** dialog. Vetted CIVITA scientific working group members use the Geometry Authoring Skill to generate a contribution ZIP and submit that unchanged package to `civita-geometry-contributions/submissions/` in the [private unified contribution archive](https://github.com/civita-network/civita-contributions). Maintainer verification and merge acknowledge archival. Scientific approval, authoritative library integration, and formal release follow separate workflows.

The [Tests](https://civita.network/explore#tests) page provides the **Contribute a New Test** dialog with **Download Test Development Skill** and **Copy GitHub Submission Prompt**. The package holds the Test Authoring and Test Auditing skills; the independent audit is optional. Contributors submit the unchanged candidate ZIP to `civita-test-contributions/submissions/` in the same archive, under the same safeguards. `node tests/e2e/contribute-test-guidance.mjs` checks the dialog, the download checksum, the exact prompt, focus handling, the unaffected Geometry dialog and a narrow layout, with the same settings as the other end-to-end tests.

The [Boundary Interface Types](https://civita.network/explore#boundary_interface_types) page provides the **Development Resources** dialog (BI-F19, CIVITA-ADR-EDB-0018). It publishes the Scientific Development Guidelines and the Independent Audit Checklist, `BOUNDARY_INTERFACE_DEVELOPMENT_GUIDELINES.md` and `BOUNDARY_INTERFACE_AUDIT_CHECKLIST.md` of civita-experimental-database-schema, as researcher development and verification resources. They are not Skills or canonical type definitions. `scripts/boundary-interface-resources.mjs` pins both documents to one schema commit with their SHA-256 checksums. At synchronization it renders them from Markdown with the existing `react-markdown` and `remark-gfm` and resolves their repository-relative references to that commit. A reference to the other document opens it in the dialog. Each document links to its authoritative GitHub version on `main` and to the published revision. To publish a revised document, update the pinned commit and checksums and rerun the Browser synchronization. `node --test tests/boundary-interface-resources.test.mjs` checks the rendering offline. With `CIVITA_EXPERIMENTAL_SCHEMA_DIR`, it also checks the checksums, every reference and the generated Browser. `node tests/e2e/boundary-interface-resources.mjs` checks placement on that page only, equality with the authoritative Markdown at the pinned commit and on `main`, links, licensing, focus, the unaffected Geometry and Test dialogs and 390 and 360 px layouts. Where the GitHub API is unavailable, `CIVITA_TEST_RESOLVE_COMMITS=1` resolves current-main lookups with `git ls-remote`.

Run `node tests/e2e/website-suspension.mjs` after building with a public policy bundle. The test starts a local production server with synthetic legacy settings and blocks provider fetches.

## Project layout

- `src/app/` contains Home, Explore, Contribute, Documentation, and About. The
  root layout provides the header, footer, and main content area.
- `src/app/globals.css` defines the CIVITA color tokens and content width.
- `src/components/` contains the navigation and reusable UI. Application cards
  can be placed in a responsive grid with `grid gap-6 md:grid-cols-2`.
- `src/config/site.ts` contains the brand, logo metadata, and navigation.
  The original CIVITA logo is at `public/images/civita-logo.png`.
- `src/config/applications.ts` lists the four initial applications. To activate
  an application, add its verified external URL and set its status to
  `available`.

## Deployment

The CIVITA website is developed using Next.js and deployed through Vercel. The production deployment is connected to the `civita-network/civita-website` GitHub repository.

## Deployment configuration

For a future Vercel deployment, select this directory as the project root and
use the Next.js framework preset. Set `SITE_URL` to the full production origin
if you want to override the Vercel production domain used for Open Graph image
URLs. Local builds default to `http://localhost:3000`.

## License and Copyright

Original website software and scripts are licensed under [MIT](LICENSE). CIVITA-authored explanatory text follows CC BY 4.0. The CIVITA identity assets and imported working-group roster have separate rights. See [the local license scope](LICENSING.md). Copyright in original software contributions remains with the respective contributors or other applicable rights holders.

See the [CIVITA licensing policy](https://github.com/civita-network/civita/blob/main/LICENSING.md), [authors and attribution](https://github.com/civita-network/civita/blob/main/AUTHORS.md), and [contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).
