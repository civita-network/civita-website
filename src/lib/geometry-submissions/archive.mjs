import { crc32 } from "node:zlib";
import yauzl from "yauzl";
import { entryLimit, expandedLimit, hasZipSignature } from "../../../public/civita-browser/geometry-protocol.mjs";

const rootFiles = {
  "geometry.json": 128_000,
  "geometry.tex": 256_000,
  "geometry.pdf": 8_000_000,
  "geometry.svg": 8_000_000,
  "civita_geometry_style.tex": 256_000,
  "INTERACTION.md": 2_000_000,
  "REPORT.md": 512_000,
};
const required = ["geometry.json", "geometry.tex", "INTERACTION.md", "REPORT.md"];
const supportingGroups = new Set(["inputs", "validation"]);
const textExtensions = new Set(["txt", "md", "log", "csv", "json", "tex"]);
const imageExtensions = new Set(["pdf", "svg", "png", "jpg", "jpeg", "webp", "tif", "tiff"]);
const utf8 = new TextDecoder("utf-8", { fatal: true });

export class ArchiveError extends Error {}

function structure(condition, message = "The ZIP is malformed or uses an unsupported layout.") {
  if (!condition) throw new ArchiveError(message);
}

export function decodeText(bytes) {
  const text = utf8.decode(bytes);
  if (!text.trim() || text.includes("\0")) throw new ArchiveError("The ZIP contains an empty or invalid text file.");
  return text;
}

function matchesType(path, bytes) {
  const extension = path.split(".").at(-1).toLowerCase();
  if (textExtensions.has(extension)) return Boolean(decodeText(bytes));
  switch (extension) {
    case "pdf":
      return /^%PDF-[12]\.\d/u.test(bytes.subarray(0, 8).toString("ascii")) &&
        /%%EOF[\t\r\n ]*$/u.test(bytes.subarray(-1024).toString("latin1"));
    case "svg":
      return /^(?:\s|<\?xml[^?]*\?>|<!--[\s\S]*?-->)*<svg(?:\s|>)/u.test(decodeText(bytes).slice(0, 4096));
    case "png":
      return bytes.length >= 45 &&
        bytes.subarray(0, 16).toString("hex") === "89504e470d0a1a0a0000000d49484452" &&
        bytes.subarray(-12).toString("hex") === "0000000049454e44ae426082";
    case "jpg":
    case "jpeg":
      return bytes.length >= 12 && bytes.subarray(0, 3).toString("hex") === "ffd8ff" &&
        bytes.subarray(-2).toString("hex") === "ffd9";
    case "webp":
      return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "tif":
    case "tiff":
      return bytes.length >= 8 && ["49492a00", "4d4d002a"].includes(bytes.subarray(0, 4).toString("hex"));
    default:
      return false;
  }
}

function entryPath(entry, paths) {
  const directory = entry.fileName.endsWith("/");
  const path = directory ? entry.fileName.slice(0, -1) : entry.fileName;
  const parts = path.split("/");
  // Reject platform-dependent paths and names that could become aliases during
  // extraction. Case-folded and NFC-equivalent names also share one slot.
  const safePart = part => part.length <= 120 && !/^[.\s]|[.\s]$|[:\\<>"|?*\p{Cc}\p{Cf}\uFFFD]/u.test(part) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part);
  structure(path.length <= 240 && parts.length <= 8 && parts.every(part => part && safePart(part)),
    "The ZIP contains an unsafe file path.");
  const key = path.normalize("NFC").toLowerCase();
  structure(!paths.has(key), "The ZIP contains duplicate file paths.");
  paths.set(key, directory);

  const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
  structure(!(entry.externalFileAttributes & 0x408) &&
    (!(entry.externalFileAttributes & 0x10) || directory) &&
    (mode === 0 || mode === (directory ? 0o040000 : 0o100000)),
  "The ZIP must contain ordinary files and directories.");
  structure((entry.generalPurposeBitFlag & ~0x80e) === 0 && [0, 8].includes(entry.compressionMethod),
    "Use an unencrypted ZIP with stored or deflated entries.");

  const group = supportingGroups.has(parts[0]) && parts[0];
  if (directory) {
    structure(group && entry.uncompressedSize === 0, "Use only inputs/ and validation/ for supporting directories.");
  } else {
    const extension = parts.at(-1).split(".").at(-1).toLowerCase();
    structure(Object.hasOwn(rootFiles, path) || (group && parts.length > 1 && parts.at(-1).includes(".") &&
      (textExtensions.has(extension) || imageExtensions.has(extension))),
    "The ZIP contains an unsupported file or an unexpected root entry.");
    structure(entry.uncompressedSize > 0 && entry.uncompressedSize <= (rootFiles[path] ?? 8_000_000),
      "A ZIP entry is empty or exceeds its size limit.");
  }
  return { path, directory, group };
}

function matchHeader(archive, centralOffset, entry, local) {
  const { generalPurposeBitFlag: flags, compressionMethod, crc32: crc, compressedSize, uncompressedSize } = entry;
  const rawName = yauzl.getFileNameLowLevel(flags, entry.fileNameRaw, [], true);
  const localName = yauzl.getFileNameLowLevel(flags, local.fileName, yauzl.parseExtraFields(local.extraField), true);
  structure(rawName === entry.fileName && localName === rawName && local.fileName.equals(entry.fileNameRaw) &&
    flags === local.generalPurposeBitFlag && compressionMethod === local.compressionMethod);
  const end = local.fileDataStart + compressedSize;
  structure(end <= centralOffset);
  if (!(flags & 8)) {
    structure(local.crc32 === crc && local.compressedSize === compressedSize && local.uncompressedSize === uncompressedSize);
    return end;
  }
  const descriptor = end + 16 <= centralOffset && archive.readUInt32LE(end) === 0x08074b50 ? end + 4 : end;
  structure(descriptor + 12 <= centralOffset && archive.readUInt32LE(descriptor) === crc &&
    archive.readUInt32LE(descriptor + 4) === compressedSize && archive.readUInt32LE(descriptor + 8) === uncompressedSize);
  return descriptor + 12;
}

async function readEntry(zip, entry, retain) {
  const chunks = [];
  let length = 0;
  let checksum = 0;
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    length += chunk.length;
    structure(length <= entry.uncompressedSize, "A ZIP entry expands beyond its declared size.");
    checksum = crc32(chunk, checksum);
    if (retain) chunks.push(chunk);
  }
  structure(length === entry.uncompressedSize && checksum === entry.crc32, "A ZIP entry failed its size or checksum check.");
  return Buffer.concat(chunks, retain ? length : 0);
}

export async function inspectArchive(archive) {
  let zip;
  try {
    const end = archive.length - 22;
    structure(end >= 0 && hasZipSignature(archive) && archive.readUInt32LE(end) === 0x06054b50 &&
      archive.readUInt32LE(end + 4) === 0 && archive.readUInt16LE(end + 20) === 0);
    const count = archive.readUInt16LE(end + 10);
    const centralOffset = archive.readUInt32LE(end + 16);
    structure(count > 0 && count <= entryLimit, "The ZIP must contain between 1 and 128 entries.");
    structure(count === archive.readUInt16LE(end + 8) && centralOffset + archive.readUInt32LE(end + 12) === end);
    zip = await yauzl.fromBufferPromise(archive, { strictFileNames: true, validateEntrySizes: true });
    structure(zip.entryCount === count);

    const paths = new Map();
    const entries = [];
    let expandedBytes = 0;
    for await (const entry of zip.eachEntry()) {
      const info = entryPath(entry, paths);
      expandedBytes += entry.uncompressedSize;
      structure(expandedBytes <= expandedLimit, "The ZIP exceeds the 20 MB expanded size limit.");
      const local = await zip.readLocalFileHeaderPromise(entry);
      entries.push({ entry, info, end: matchHeader(archive, centralOffset, entry, local) });
    }

    let offset = 0;
    for (const { entry, end: next } of entries.sort((left, right) =>
      left.entry.relativeOffsetOfLocalHeader - right.entry.relativeOffsetOfLocalHeader)) {
      structure(entry.relativeOffsetOfLocalHeader === offset);
      offset = next;
    }
    structure(offset === centralOffset);
    for (const path of paths.keys()) {
      for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
        structure(paths.get(path.slice(0, slash)) !== false, "A ZIP file conflicts with a directory.");
      }
    }

    const names = new Set(entries.map(({ info }) => info.path));
    const missing = required.filter(path => !names.has(path));
    structure(missing.length === 0, "Missing required ZIP files: " + missing.join(", ") + ".");
    const files = new Map();
    const supportingFiles = { inputs: 0, validation: 0 };
    for (const { entry, info: { path, group, directory } } of entries) {
      const bytes = await readEntry(zip, entry, !directory);
      if (directory) continue;
      structure(matchesType(path, bytes), Object.hasOwn(rootFiles, path)
        ? path + " does not match its required file format."
        : "A supporting file does not match its declared format.");
      if (group) supportingFiles[group] += 1;
      else files.set(path, bytes);
    }
    return { files, expandedBytes, entryCount: count, supportingFiles };
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError("The ZIP is malformed or contains an unsafe archive entry.");
  } finally {
    zip?.close();
  }
}
