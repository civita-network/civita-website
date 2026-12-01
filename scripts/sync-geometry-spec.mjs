import { writeFile } from "node:fs/promises";

const revision = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(revision ?? "")) {
  throw new Error("Usage: node scripts/sync-geometry-spec.mjs <full civita-schema commit SHA>");
}

const base = `https://raw.githubusercontent.com/civita-network/civita-schema/${revision}/`;
async function get(path, binary = false) {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return binary ? Buffer.from(await response.arrayBuffer()) : response.text();
}

const [schemaText, libraryText, standardText, validator, license, figure, pdfLicense, pdf] =
  await Promise.all([
    get("geometry_library.schema.json"),
    get("geometry_library.json"),
    get("geometry_figure_design_standard.json"),
    get("scripts/geometry_library_validation.mjs"),
    get("LICENSE"),
    get("figures/geometries/tikz/prism.tex"),
    get("LICENSE-CC0"),
    get("figures/geometries/generated/prism.pdf", true),
  ]);

const schema = JSON.parse(schemaText);
const library = JSON.parse(libraryText);
const standard = JSON.parse(standardText);
if (!schema.$defs?.geometry || !schema.$defs?.identifier?.pattern || !library.geometries?.prism) {
  throw new Error("Review the geometry contribution adapter against this upstream revision.");
}
const definitions = structuredClone(schema.$defs);
for (const [definition, field] of [["geometry", "geometry_type_id"], ["reference_system", "figure"]]) {
  if (!definitions[definition].required.includes(field) || !definitions[definition].properties[field]) {
    throw new Error(`Review the contribution exception for ${definition}.${field}.`);
  }
  definitions[definition].required = definitions[definition].required.filter(key => key !== field);
}
const contribution = {
  $schema: schema.$schema,
  title: "CIVITA geometry contribution",
  $ref: "#/$defs/geometry",
  $defs: definitions,
};
const manifest = {
  revision,
  schemaVersion: schema.metadata.version,
  libraryVersion: library.version,
  figureStandardVersion: standard.metadata.version,
  globalConventions: library.global_conventions,
};
const json = (data) => JSON.stringify(data, null, 2) + "\n";
const write = (file, data) => writeFile(new URL("../" + file, import.meta.url), data);
const upstream = "src/lib/geometry-submissions/upstream/";
await Promise.all([
  write(upstream + "LICENSE", license),
  write(upstream + "geometry_library_validation.mjs", validator),
  write(upstream + "contribution.schema.json", json(contribution)),
  write(upstream + "specification.json", json(manifest)),
  write("tests/fixtures/geometry/prism.json", json(library.geometries.prism)),
  write("tests/fixtures/geometry/prism.tex", figure),
  write("tests/fixtures/geometry/prism.pdf", pdf),
  write("tests/fixtures/geometry/LICENSE-CC0", pdfLicense),
]);
