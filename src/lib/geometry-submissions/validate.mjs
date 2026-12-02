import Ajv2020 from "ajv/dist/2020.js";
import { createHash } from "node:crypto";
import { acknowledgment, acknowledgmentVersion, decodeText, fileLimit, readGeometry, uploadExtension, uploads } from "../../../public/civita-browser/geometry-protocol.mjs";
import schema from "./upstream/contribution.schema.json" with { type: "json" };
import specification from "./upstream/specification.json" with { type: "json" };
import { validateLibrarySemantics } from "./upstream/geometry_library_validation.mjs";

const validateStructure = new Ajv2020({ strict: false, ownProperties: true }).compile(schema);
export const namePattern = schema.$defs.identifier.pattern;
const identifier = new RegExp(namePattern, "u");

export class ValidationError extends Error {
  constructor(message, category = "submission") {
    super(message);
    this.category = category;
  }
}

function text(form, field, label, limit, required = true) {
  const value = form.get(field);
  if (!required && value === null) return "";
  if (typeof value !== "string" || (required && !value.trim()) || value.length > limit ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value)) {
    throw new ValidationError(`${label} must be ${required ? "present and " : ""}at most ${limit} characters.`);
  }
  return value.trim();
}

function isFigure(bytes, extension) {
  if (extension === "tex") {
    const tex = decodeText(bytes);
    return !tex.includes("\0") && /\\begin\s*\{tikzpicture\}|\\tikz\b/u.test(tex);
  }
  if (extension === "pdf") {
    return /^%PDF-[12]\.\d/u.test(bytes.subarray(0, 8).toString("ascii")) &&
      /%%EOF[\t\r\n ]*$/u.test(bytes.subarray(-1024).toString("latin1"));
  }
  if (extension === "png") {
    return bytes.length >= 45 && bytes.subarray(0, 16).toString("hex") === "89504e470d0a1a0a0000000d49484452" &&
      bytes.subarray(-12).toString("hex") === "0000000049454e44ae426082";
  }
  return bytes.length >= 12 && bytes.subarray(0, 3).toString("hex") === "ffd8ff" &&
    bytes.subarray(-2).toString("hex") === "ffd9";
}

export async function validateSubmission(form) {
  const seen = new Set();
  for (const key of form.keys()) {
    if (seen.has(key) || !(Object.hasOwn(uploads, key) || ["name", "fullName", "email", "comments", "acknowledgment"].includes(key))) {
      throw new ValidationError("The form contains an unexpected or repeated field.");
    }
    seen.add(key);
  }
  const name = text(form, "name", "Proposed geometry name", 120);
  if (form.get("name") !== name || !identifier.test(name)) {
    throw new ValidationError("Use lowercase letters, digits and underscores, starting with a letter.");
  }
  if (form.get("acknowledgment") !== "accepted") {
    throw new ValidationError("Confirm the contribution acknowledgment to submit.", "acknowledgment");
  }
  // Attribution and correspondence details are optional and self-reported: the
  // signed-in account (possibly a shared development account) does not identify
  // the individual contributor.
  const fullName = text(form, "fullName", "Contributor name", 160, false);
  const email = text(form, "email", "Contributor email", 254, false);
  if (email && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) {
    throw new ValidationError("Enter a valid contributor email address.");
  }
  const comments = text(form, "comments", "Additional comments", 3000, false);

  let total = 0;
  let geometry;
  const files = [];
  for (const [key, rule] of Object.entries(uploads)) {
    const file = form.get(key);
    try {
      const extension = uploadExtension(file, rule);
      if (!extension) continue;
      total += file.size;
      if (total > fileLimit) throw new Error("The combined files exceed 3.8 MB.");
      const bytes = Buffer.from(await file.arrayBuffer());
      if (key === "geometry") geometry = readGeometry(bytes, name);
      else if (!isFigure(bytes, extension)) throw new Error(`${rule.label} content does not match its required format.`);
      const basename = key === "figure" ? "geometry" : key === "pdf" ? "geometry" : key;
      files.push({
        path: `${basename}.${extension}`,
        bytes,
        originalFilename: file.name,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    } catch (error) {
      throw new ValidationError(error instanceof TypeError ? `${rule.label} must be valid UTF-8 text.` : error.message);
    }
  }

  if (!validateStructure(geometry)) {
    const issue = validateStructure.errors[0];
    throw new ValidationError(`Geometry schema ${issue.instancePath || "/"}: ${issue.message}`, "structure");
  }
  // Expression parsing is recursive upstream. Bound expression length before
  // invoking it so anonymous uploads cannot exhaust the parser's stack.
  const pending = [geometry];
  while (pending.length) {
    const value = pending.pop();
    if (value && typeof value === "object") for (const child of Object.values(value)) pending.push(child);
    if (typeof value === "string" && value.length > 4096) {
      throw new ValidationError("Individual geometry text values may not exceed 4096 characters.", "structure");
    }
  }
  const semantic = validateLibrarySemantics({
    global_conventions: specification.globalConventions,
    geometries: { [name]: { geometry_type_id: "GLOB-GEO0000", ...geometry } },
  });
  if (!semantic.valid) throw new ValidationError(semantic.errors[0].message.slice(0, 700), "semantics");

  // Optional contact details are returned separately: storage keeps them only in the
  // private, editable review issue, never in committed files.
  const contact = fullName || email ? { ...(fullName && { name: fullName }), ...(email && { email }) } : null;
  return {
    name,
    files,
    contact,
    metadata: {
      proposedName: name,
      ...(comments && { comments }),
      acknowledgment: { version: acknowledgmentVersion, text: acknowledgment, accepted: true },
      specifications: {
        repository: "civita-network/civita-schema",
        revision: specification.revision,
        geometrySchemaVersion: specification.schemaVersion,
        geometryLibraryVersion: specification.libraryVersion,
        figureDesignStandardVersion: specification.figureStandardVersion,
      },
      files: files.map(({ path, originalFilename, sha256, bytes }) => ({
        path, originalFilename, sha256, size: bytes.length,
      })),
      validation: {
        protocol: 1, fileChecks: "passed", structure: "passed", semanticChecks: "passed",
        scientificReview: "pending", figureDesignReview: "pending",
      },
    },
  };
}
