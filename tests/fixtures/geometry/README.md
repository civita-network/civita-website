# Geometry ZIP regression fixture

`civita_geometry_stepped_prism_fixture.zip` was assembled following the
[CIVITA Geometry Authoring Skill v0.2.0 preview](https://github.com/civita-network/civita-skills/blob/a4847fb19e50a19cc17ef7d638d2cfe72e0af358/skills/geometry-authoring/distribution/civita-geometry-authoring-v0.2.0.zip).
The extracted bundle records skill source `2cfbe8ea5c2c58ea3756691895555cbfb6518d55`
and scientific revision `ec6e381f85d6ed24cbb9e47b8ed070616954d7e0`. The fixture
contains a simulated interaction and synthetic values for intake testing.

The bundled `validateGeometryLibraries` and `validateGeometryInstance` checks
ran with Node.js 24. They verified the inclusive length boundary and rejected
a fractional step count and insufficient span. The included PDF and SVG were
built with shell escape disabled using pdfLaTeX and pdftocairo. `REPORT.md`
and the archived logs record the outcomes and the pending independent review.

SHA-256 `72cf33c35465bf2b0b377881a47fd9ceb5e532445a3ce047272f18985b086ec3`.

The older individual Prism files are retained as Browser catalog and supporting
test references. Their original upstream license notice remains in this directory.
