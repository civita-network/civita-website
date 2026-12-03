import { execFileSync } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { policyDocuments } from "../src/lib/policy-documents.mjs";

const commitPattern = /^[0-9a-f]{40}$/;
const rawRepository = "https://raw.githubusercontent.com/civita-network/civita";
const output = new URL("../src/data/policies.generated.json", import.meta.url);

function parseDocument(text, definition, review) {
  const [heading, ...lines] = text.trim().replace(/\r\n/g, "\n").split("\n");
  const title = /^# (.+)$/.exec(heading)?.[1]?.trim();
  const dateIndex = lines.findIndex((line) => line.trim() !== "");
  const dateLine = lines[dateIndex]?.match(/^\*\*Effective date:\*\*\s+(.+)$/);
  const candidate = dateLine?.[1].trim();
  const effectiveDate = candidate && /^\d{4}-\d{2}-\d{2}$/.test(candidate)
    && new Date(candidate).toJSON()?.slice(0, 10) === candidate ? candidate : null;

  if (dateLine) lines.splice(dateIndex, 1);
  const markdown = lines.join("\n").trim();
  if (!title || !markdown) throw new Error(`${definition.file} must have a Markdown title and body.`);
  if (!review && !effectiveDate && (definition.requiresEffectiveDate || dateLine)) {
    throw new Error(`${definition.file} needs an approved effective date in YYYY-MM-DD format.`);
  }
  return { ...definition, title, effectiveDate, markdown };
}

async function fetchDocument(revision, file) {
  const response = await fetch(`${rawRepository}/${revision}/${file}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Could not retrieve ${file} at ${revision}: HTTP ${response.status}.`);
  return response.text();
}

export async function loadPolicyBundle(env, retrieve = fetchDocument) {
  const approvedRevision = env.CIVITA_POLICY_REVISION;
  const reviewRepository = env.CIVITA_POLICY_REVIEW_REPO;
  if (!approvedRevision && !reviewRepository) return null;
  if (approvedRevision && reviewRepository) {
    throw new Error("Choose either an approved policy revision or local review.");
  }
  if (reviewRepository && (env.VERCEL || env.CI)) {
    throw new Error("Draft policy review is only available for local builds.");
  }

  const review = Boolean(reviewRepository);
  const git = (...args) => execFileSync("git", ["-C", resolve(reviewRepository), ...args], { encoding: "utf8" });
  const revision = review ? git("rev-parse", "HEAD").trim() : approvedRevision;
  if (!commitPattern.test(revision)) throw new Error("CIVITA_POLICY_REVISION must be a full Git commit SHA.");

  const documents = await Promise.all(policyDocuments.map(async (definition) => {
    const text = review ? git("show", `${revision}:${definition.file}`) : await retrieve(revision, definition.file);
    return parseDocument(text, definition, review);
  }));
  return { revision, review, documents };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bundle = await loadPolicyBundle(process.env);
  const temporary = new URL(`../src/data/policies.generated.${process.pid}.tmp`, import.meta.url);
  writeFileSync(temporary, JSON.stringify(bundle) + "\n");
  renameSync(temporary, output);
}
