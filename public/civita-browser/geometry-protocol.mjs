export const requestLimit = 4_000_000;
export const fileLimit = 3_800_000;
export const uploads = {
  geometry: { label: "Geometry JSON", required: true, extensions: ["json"], limit: 128_000 },
  figure: { label: "LaTeX/TikZ source", required: true, extensions: ["tex"], limit: 256_000 },
  pdf: { label: "Compiled PDF", extensions: ["pdf"], limit: 2_000_000 },
  sketch: { label: "Original sketch", extensions: ["pdf", "png", "jpg", "jpeg"], limit: 2_000_000 },
};

export function uploadExtension(file, rule) {
  if (typeof file === "string" || !file?.name || file.size === 0) {
    if (!rule.required && (!file || (file?.name === "" && file.size === 0))) return null;
    throw new Error(`Select a non-empty ${rule.label} file.`);
  }
  if (file.name.length > 200 || /[\/\\\p{Cc}\p{Cf}]/u.test(file.name)) {
    throw new Error(`${rule.label} has an invalid filename.`);
  }
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (!file.name.includes(".") || !rule.extensions.includes(extension)) {
    throw new Error(`${rule.label} must use ${rule.extensions.map(ext => "." + ext).join(", ")}.`);
  }
  if (file.size > rule.limit) throw new Error(`${rule.label} exceeds ${rule.limit.toLocaleString("en-US")} bytes.`);
  return extension;
}

export function decodeText(bytes) {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function readGeometry(bytes, name) {
  let geometry;
  try {
    geometry = JSON.parse(decodeText(bytes));
  } catch {
    throw new Error("Geometry JSON must contain valid UTF-8 JSON.");
  }
  if (!geometry || typeof geometry !== "object" || Array.isArray(geometry)) {
    throw new Error("Upload a single geometry JSON object.");
  }
  if (geometry.name !== name) throw new Error("The JSON name must match the proposed geometry name.");
  return geometry;
}
