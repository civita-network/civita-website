import Ajv2020 from "ajv/dist/2020.js";
import { createHash } from "node:crypto";
import { acknowledgment, acknowledgmentVersion, archiveName } from "../../../public/civita-browser/geometry-protocol.mjs";
import { ArchiveError, decodeText, inspectArchive } from "./archive.mjs";
import schema from "./upstream/contribution.schema.json" with { type: "json" };
import specification from "./upstream/specification.json" with { type: "json" };
import { validateLibrarySemantics, validateLibraryStructure } from "./upstream/geometry_library_validation.mjs";

const candidateSchema = { validate: new Ajv2020({ strict: false, ownProperties: true }).compile(schema) };
const knownNames = new Set(specification.existingGeometryNames);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const namePattern = schema.$defs.identifier.pattern;

export class ValidationError extends Error {
  constructor(message, category = "submission") {
    super(message);
    this.category = category;
  }
}

function allowFields(form, allowed) {
  const seen = new Set();
  for (const key of form.keys()) {
    if (seen.has(key) || !allowed.includes(key)) throw new ValidationError("The form contains an unexpected or repeated field.");
    seen.add(key);
  }
}

function optionalText(form, field, label, limit) {
  const value = form.get(field);
  if (value === null) return "";
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value)) {
    throw new ValidationError(label + " must be at most " + limit + " characters.");
  }
  return value.trim();
}

// REPORT.md is human-readable. A declared outcome can inform review, while
// format and text alone cannot establish that the reported checks ran.
function reviewEvidence(files, supportingFiles) {
  const outcomes = new Set();
  for (const line of decodeText(files.get("REPORT.md")).split(/\r?\n/u)) {
    const plain = line.replace(/[*#>|]/gu, "").trim();
    const match = /^(?:[-\s]+)?official (?:automated |candidate )*validation(?: status)?\s*[:—–-]\s*(passed|failed|incomplete)\b/iu.exec(plain);
    if (match) outcomes.add(match[1].toLowerCase());
  }
  const reportedOfficialValidation = outcomes.size === 1 ? [...outcomes][0] : "unclassified";
  const warnings = [];
  if (reportedOfficialValidation !== "passed") {
    warnings.push({
      category: "verification",
      message: reportedOfficialValidation === "unclassified"
        ? "REPORT.md has no unambiguous official validation status. A reviewer must check the report."
        : "REPORT.md reports official validation as " + reportedOfficialValidation + ". A reviewer must check the reported limitations.",
    });
  }
  if (!supportingFiles.validation) warnings.push({ category: "verification", message: "No supporting records were provided in validation/." });
  if (!files.has("civita_geometry_style.tex")) warnings.push({ category: "verification", message: "The shared TikZ style is absent from the ZIP." });
  if (!files.has("geometry.pdf") && !files.has("geometry.svg")) {
    warnings.push({ category: "verification", message: "The ZIP contains neither rendered figure output. Compilation and figure review remain open." });
  }
  return { reportedOfficialValidation, warnings };
}

function validateGeometry(files, name) {
  let geometry;
  try {
    geometry = JSON.parse(decodeText(files.get("geometry.json")));
  } catch {
    throw new ValidationError("geometry.json must contain one valid UTF-8 JSON definition.", "structure");
  }
  if (geometry?.name !== name) throw new ValidationError("The geometry name must match the ZIP filename.", "structure");

  // Keep the official recursive expression parser within the intake text limit.
  const pending = [geometry];
  while (pending.length) {
    const value = pending.pop();
    if (value && typeof value === "object") {
      for (const child of Object.values(value)) pending.push(child);
    } else if (typeof value === "string" && value.length > 4096) {
      throw new ValidationError("Individual geometry text values may not exceed 4096 characters.", "structure");
    }
  }

  const structure = validateLibraryStructure(candidateSchema, geometry);
  if (!structure.valid) throw new ValidationError("Geometry schema " + structure.errors[0].message.slice(0, 700), "structure");
  // Accept packages authored with either the current layout or the published v0.5.0 skill.
  const figurePaths = [
    "libraries/geometry/figures/generated/" + name + ".svg",
    "figures/geometries/generated/" + name + ".svg",
  ];
  if (geometry.geometry_type_id !== "GLOB-GEO0000" || geometry.version !== "1.0.0" ||
    !figurePaths.includes(geometry.reference_system.figure.path)) {
    throw new ValidationError("Use the skill’s provisional geometry identifier, version and figure path.", "structure");
  }
  if (knownNames.has(name)) throw new ValidationError("This geometry name already exists in the authoritative library.", "semantics");
  const semantic = validateLibrarySemantics({
    global_conventions: specification.globalConventions,
    geometries: { [name]: geometry },
  });
  if (!semantic.valid) throw new ValidationError(semantic.errors[0].message.slice(0, 700), "semantics");
  const tex = decodeText(files.get("geometry.tex"));
  if (!/\\begin\s*\{tikzpicture\}|\\tikz\b/u.test(tex)) {
    throw new ValidationError("geometry.tex must contain a TikZ figure.", "structure");
  }
  const style = files.get("civita_geometry_style.tex");
  if (style && sha256(style) !== specification.sharedStyleSha256) {
    throw new ValidationError("Use the unchanged official civita_geometry_style.tex from the skill bundle.", "structure");
  }
}

async function readArchive(file) {
  try {
    const name = archiveName(file);
    const bytes = Buffer.from(await file.arrayBuffer());
    return { name, filename: file.name, bytes, checksum: sha256(bytes) };
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : "The ZIP could not be read.", "structure");
  }
}

async function validatePackage({ name, filename, bytes, checksum }) {
  let inspected;
  try {
    inspected = await inspectArchive(bytes);
  } catch (error) {
    throw new ValidationError(error instanceof ArchiveError ? error.message : "The ZIP could not be read.", "structure");
  }
  const { files, expandedBytes, entryCount, supportingFiles } = inspected;
  validateGeometry(files, name);
  return {
    name,
    archive: {
      filename,
      sha256: checksum,
      compressedBytes: bytes.length,
      expandedBytes,
      entryCount,
      rootFiles: [...files.keys()].sort(),
      supportingFiles,
    },
    validation: {
      protocol: 2,
      archiveChecks: "passed",
      structure: "passed",
      semanticChecks: "passed",
      ...reviewEvidence(files, supportingFiles),
      scientificReview: "pending",
      figureDesignReview: "pending",
    },
  };
}

export async function checkPackage(form) {
  allowFields(form, ["archive"]);
  const { name, validation } = await validatePackage(await readArchive(form.get("archive")));
  return { name, validation };
}

export async function readSubmission(form) {
  allowFields(form, ["archive", "fullName", "email", "comments", "acknowledgment"]);
  if (form.get("acknowledgment") !== "accepted") {
    throw new ValidationError("Confirm the contribution acknowledgment to submit.", "acknowledgment");
  }
  const fullName = optionalText(form, "fullName", "Contributor name", 160);
  const email = optionalText(form, "email", "Contributor email", 254);
  if (email && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) {
    throw new ValidationError("Enter a valid contributor email address.");
  }
  const comments = optionalText(form, "comments", "Additional comments", 3000);
  return {
    ...await readArchive(form.get("archive")),
    contact: fullName || email ? { name: fullName, email } : null,
    comments,
  };
}

export async function validateSubmission(input) {
  const { name, archive, validation } = await validatePackage(input);
  return {
    proposedName: name,
    archive,
    acknowledgment: { version: acknowledgmentVersion, text: acknowledgment, accepted: true },
    specifications: {
      repository: "civita-network/civita-schema",
      revision: specification.revision,
      geometrySchemaVersion: specification.schemaVersion,
      geometryLibraryVersion: specification.libraryVersion,
      figureDesignStandardVersion: specification.figureStandardVersion,
    },
    validation,
  };
}
