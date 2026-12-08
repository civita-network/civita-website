import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const revision = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(revision ?? "")) {
  throw new Error("Usage: node scripts/sync-geometry-spec.mjs <full civita-schema commit SHA>");
}

const base = `https://raw.githubusercontent.com/civita-network/civita-schema/${revision}/`;
async function get(path, legacyPath) {
  const response = await fetch(base + path);
  if (response.status === 404 && legacyPath) return get(legacyPath);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

const [schemaText, libraryText, standardText, validator, license, style] =
  await Promise.all([
    get("libraries/geometry/geometry_library.schema.json", "geometry_library.schema.json"),
    get("libraries/geometry/geometry_library.json", "geometry_library.json"),
    get("libraries/geometry/geometry_figure_design_standard.json", "geometry_figure_design_standard.json"),
    get("scripts/geometry_library_validation.mjs"),
    get("LICENSE"),
    get("libraries/geometry/figures/tikz/civita_geometry_style.tex", "figures/geometries/tikz/civita_geometry_style.tex"),
  ]);

const schema = JSON.parse(schemaText);
const library = JSON.parse(libraryText);
const standard = JSON.parse(standardText);
if (!schema.$defs?.geometry || !schema.$defs?.identifier?.pattern || !library.geometries?.prism) {
  throw new Error("Review the geometry contribution adapter against this upstream revision.");
}
const contribution = {
  $schema: schema.$schema,
  title: "CIVITA geometry contribution",
  $ref: "#/$defs/geometry",
  $defs: schema.$defs,
};
const manifest = {
  revision,
  schemaVersion: schema.metadata.version,
  libraryVersion: library.version,
  figureStandardVersion: standard.metadata.version,
  globalConventions: library.global_conventions,
  existingGeometryNames: Object.keys(library.geometries),
  sharedStyleSha256: createHash("sha256").update(style).digest("hex"),
};
const json = (data) => JSON.stringify(data, null, 2) + "\n";
const write = (file, data) => writeFile(new URL("../" + file, import.meta.url), data);
const upstream = "src/lib/geometry-submissions/upstream/";
await Promise.all([
  write(upstream + "LICENSE", license),
  write(upstream + "geometry_library_validation.mjs", validator),
  write(upstream + "contribution.schema.json", json(contribution)),
  write(upstream + "specification.json", json(manifest)),
]);
