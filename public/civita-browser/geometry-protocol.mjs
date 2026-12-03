export const requestLimit = 4_000_000;
export const archiveLimit = 3_800_000;
export const expandedLimit = 20_000_000;
export const entryLimit = 128;

export const acknowledgment = "By submitting this contribution, I confirm that I am authorized to share the submitted material and that it may be reviewed and, if accepted, published in the relevant CIVITA GitHub repository under its applicable license. I understand that submission does not guarantee acceptance.";
export const acknowledgmentVersion = "2026-12-02";
export const licensingPolicyUrl = "https://github.com/civita-network/civita/blob/main/LICENSING.md";
export const contributionGuidelinesUrl = "https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md";

export function isSubmissionId(value) {
  return typeof value === "string" && value.length === 49 && /^SUB-GEO-[1-9][0-9]{3}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
}

export function archiveName(file) {
  if (!file?.name || !file.size) throw new Error("Select a non-empty geometry ZIP.");
  if (file.size > archiveLimit) throw new Error("The ZIP exceeds the 3.8 MB upload limit.");
  const match = /^civita_geometry_([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\.zip$/u.exec(file.name);
  if (!match || match[0] !== file.name || match[1].length > 120) {
    throw new Error("Use the skill’s civita_geometry_<geometry_name>.zip filename.");
  }
  return match[1];
}

export function hasZipSignature(bytes) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
