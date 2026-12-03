import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { acknowledgment, acknowledgmentVersion } from "../../../public/civita-browser/geometry-protocol.mjs";
import { validateSubmission } from "./validate.mjs";

const repository = "https://api.github.com/repos/civita-network/civita-geometry-contributions";
const reviewRepository = "https://github.com/civita-network/civita-geometry-contributions";

export function configuration(env = process.env) {
  if (env.GEOMETRY_SUBMISSIONS_ENABLED !== "1" || !env.GEOMETRY_GITHUB_TOKEN ||
      !env.GEOMETRY_RATE_LIMIT_TOKEN || (env.GEOMETRY_RATE_LIMIT_SECRET?.length ?? 0) < 32) return null;
  try {
    const url = new URL(env.GEOMETRY_RATE_LIMIT_URL);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".upstash.io") ||
        url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) return null;
    return {
      githubToken: env.GEOMETRY_GITHUB_TOKEN,
      rateUrl: url.href,
      rateToken: env.GEOMETRY_RATE_LIMIT_TOKEN,
      rateSecret: env.GEOMETRY_RATE_LIMIT_SECRET,
      origin: "https://civita.network",
    };
  } catch {
    return null;
  }
}

const rateScript = `
local client = tonumber(redis.call("GET", KEYS[1]) or "0")
local global = tonumber(redis.call("GET", KEYS[2]) or "0")
if client >= 6 or global >= 60 then return 0 end
for _, key in ipairs(KEYS) do
  if redis.call("INCR", key) == 1 then redis.call("EXPIRE", key, 3600) end
end
return 1`;

export async function admit(request, config) {
  // Vercel sets this header at ingress. Missing or malformed IP fails closed.
  const ip = request.headers.get("x-vercel-forwarded-for")?.trim() ?? "";
  if (!isIP(ip)) throw new Error("Missing trusted client address");
  const identity = createHmac("sha256", config.rateSecret).update(ip).digest("hex");
  const response = await fetch(config.rateUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.rateToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", rateScript, "2", `{civita-geometry}:client:${identity}`, "{civita-geometry}:global"]),
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Rate limiter unavailable");
  const { result } = await response.json();
  if (result !== 0 && result !== 1) throw new Error("Invalid rate limiter result");
  return result === 1;
}

class GitHubError extends Error {
  constructor(status) {
    super(`GitHub API HTTP ${status}`);
    this.status = status;
  }
}

export class ReviewPendingError extends Error {
  constructor(id) {
    super(`ZIP saved as ${id}. The review issue could not be confirmed. Retry with the original ZIP and details. If it remains pending, contact the maintainer with this identifier.`);
  }
}

export class SubmissionConflictError extends Error {}

// Machine-readable identity of a review issue, always the first line of its body.
// Reconciliation after an ambiguous GitHub response trusts only this marker,
// verified against the stored manifest, never the title, which reviewers may edit.
// Contributor-supplied text appears later in the body, so it cannot supply the
// marker. Reviewers must keep the first line unchanged.
export const REVIEW_MARKER_VERSION = 1;
const markerPattern = /^<!-- civita-geometry-submission:v(\d+) (\{[^\n]*\}) -->$/u;

export function reviewMarker({ id, package: packagePath, sha256 }) {
  return `<!-- civita-geometry-submission:v${REVIEW_MARKER_VERSION} ${JSON.stringify({ id, package: packagePath, sha256 })} -->`;
}

// Returns the marker of an issue body, or null when the first line is not a valid
// marker of the supported version.
export function parseReviewMarker(body) {
  if (typeof body !== "string") return null;
  const match = body.split("\n", 1)[0].replace(/\r$/u, "").match(markerPattern);
  if (!match || Number(match[1]) !== REVIEW_MARKER_VERSION) return null;
  try {
    const marker = JSON.parse(match[2]);
    if (typeof marker?.id !== "string" || typeof marker.package !== "string" || typeof marker.sha256 !== "string") return null;
    return marker;
  } catch {
    return null;
  }
}

// The review issue is the private, editable review record of a candidate. Optional
// contact details and comments are kept here, so they can be
// removed without rewriting history. No account identifier is ever recorded.
export function reviewIssue(id, submission) {
  const notes = [
    submission.contact?.name && `Name: ${submission.contact.name}`,
    submission.contact?.email && `Email: ${submission.contact.email}`,
    submission.comments && `Comments: ${submission.comments}`,
  ].filter(Boolean);
  const { archive, validation, specifications } = submission.metadata;
  const candidate = `${reviewRepository}/blob/main/pending/${id}`;
  return {
    title: `Review geometry contribution ${id} (${submission.name})`,
    body: [
      reviewMarker({ id, package: `pending/${id}/${archive.filename}`, sha256: archive.sha256 }),
      `Candidate package [${archive.filename}](${candidate}/${archive.filename}) · [validation metadata](${candidate}/submission.json)`,
      `SHA-256: \`${archive.sha256}\``,
      "",
      `Website archive, geometry schema, and definition semantics checks passed against civita-schema \`${specifications.revision}\`.`,
      `Official validation status reported by the contributor: ${validation.reportedOfficialValidation}.`,
      ...validation.warnings.map(({ message }) => `- ${message}`),
      "Scientific and figure design review are pending.",
      "",
      "### Review",
      "- [ ] Inspect the ZIP, `REPORT.md`, and `submission.json` in a reviewer-controlled environment.",
      "- [ ] Verify scientific and technical correctness.",
      "- [ ] Check consistency with the authoritative schemas in civita-schema and with existing geometries.",
      "- [ ] Confirm contribution rights and the applicable license.",
      "- [ ] If approved, prepare the change in civita-schema through the established GitHub workflow and link it here.",
      "- [ ] Record the outcome here and close this issue (accepted, revision requested, or declined).",
      ...(notes.length ? ["", "### Private contact and comments", "", ...notes.join("\n").replace(/\r\n?/gu, "\n").split("\n").map(line => `    ${line}`)] : []),
    ].join("\n"),
  };
}

export async function storeSubmission(input, config, fetcher = fetch) {
  const deadline = AbortSignal.timeout(48_000);
  async function github(path, method = "GET", body) {
    const response = await fetcher(repository + path, {
      method,
      headers: {
        Authorization: `Bearer ${config.githubToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.any([deadline, AbortSignal.timeout(7000)]),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) throw new GitHubError(response.status);
    return response.json();
  }

  const target = await github("");
  if (target.full_name !== "civita-network/civita-geometry-contributions" ||
      target.private !== true || target.visibility !== "private" || target.default_branch !== "main") {
    throw new Error("Storage target is not the expected private repository");
  }

  const { id } = input;
  const path = `pending/${id}`;
  const manifestPath = `${path}/submission.json`;
  const reviewPath = `review-state/${id}.json`;
  // Keep contact and comments solely in the private issue. The separated
  // operational record holds a keyed fingerprint, including the accepted terms.
  const requestDigest = createHmac("sha256", config.rateSecret)
    .update(JSON.stringify(["geometry-submission-v1", id, input.filename, input.checksum,
      acknowledgmentVersion, acknowledgment, input.contact, input.comments]))
    .digest("hex");

  const jsonFile = (path, data) => ({ path, bytes: Buffer.from(JSON.stringify(data, null, 2) + "\n") });
  const getHead = async () => (await github("/git/ref/heads/main")).object.sha;
  async function content(path, head) {
    try {
      return await github(`/contents/${path}?ref=${head}`);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async function readFile(path, head) {
    const file = await content(path, head);
    if (!file) return null;
    if (file.encoding !== "base64") throw new Error("Unexpected repository file encoding");
    return JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  }

  // Snapshot reads are pinned to the parent of the proposed commit. A
  // non-forced update cannot replace a concurrently committed result.
  async function update(plan) {
    let head = await getHead();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { files, result } = await plan(head);
      if (!files) return result;
      const [parent, entries] = await Promise.all([
        github(`/git/commits/${head}`),
        Promise.all(files.map(async ({ path, bytes }) => {
          const blob = await github("/git/blobs", "POST", { content: bytes.toString("base64"), encoding: "base64" });
          return { path, mode: "100644", type: "blob", sha: blob.sha };
        })),
      ]);
      const tree = await github("/git/trees", "POST", { base_tree: parent.tree.sha, tree: entries });
      const commit = await github("/git/commits", "POST", {
        message: `Record geometry contribution state for ${id}`, tree: tree.sha, parents: [head],
      });
      try {
        const updated = await github("/git/refs/heads/main", "PATCH", { sha: commit.sha, force: false });
        if (updated.object.sha !== commit.sha) throw new Error("Unexpected Git reference update");
        return result;
      } catch (error) {
        // Reconcile both a racing write and an interrupted response against a
        // fresh snapshot. If confirmation fails, keep the caller's ID for retry.
        const current = await getHead();
        if (current === head) throw error;
        head = current;
      }
    }
    throw new Error("Concurrent storage updates exhausted retries");
  }

  const conflict = () => new SubmissionConflictError("This submission ID is already associated with a different ZIP or submission details.");
  let validated;
  const record = await update(async head => {
    const [existing, review] = await Promise.all([readFile(manifestPath, head), readFile(reviewPath, head)]);
    if (existing || review) {
      if (!existing || existing.id !== id || review?.requestDigest !== requestDigest ||
          existing.archive?.sha256 !== input.checksum || existing.archive?.filename !== input.filename) {
        throw conflict();
      }
      return { result: existing };
    }
    if (await content(path, head)) throw conflict();
    validated ??= await validateSubmission(input);
    const manifest = { id, timestamp: new Date().toISOString(), status: "pending", ...validated };
    return {
      result: manifest,
      files: [
        { path: `${path}/${input.filename}`, bytes: input.bytes },
        jsonFile(manifestPath, manifest),
        jsonFile(reviewPath, { requestDigest, phase: "ready" }),
      ],
    };
  });

  const claim = randomUUID();
  const issue = reviewIssue(id, { ...input, metadata: record });
  try {
    const state = await update(async head => {
      const review = await readFile(reviewPath, head);
      if (review?.requestDigest !== requestDigest) throw new Error("Submission review state is unavailable");
      if (review.phase !== "ready") return { result: review };
      // A unique token makes competing proposed commits distinct, even if
      // GitHub generates both commits within the same second.
      const next = { requestDigest, phase: "creating", claim };
      return { result: next, files: [jsonFile(reviewPath, next)] };
    });
    if (state.phase === "complete" && issueNumber(state.number)) return record;
    if (state.phase !== "creating" || !state.claim) throw new Error("Unexpected submission review state");

    let number;
    if (state.claim === claim) {
      try {
        const created = await github("/issues", "POST", issue);
        if (issueNumber(created.number)) number = created.number;
      } catch (error) {
        if (error instanceof GitHubError && [400, 401, 403, 404, 410, 422, 429].includes(error.status)) {
          // These responses reject the POST. Other errors may follow a
          // successful write and must leave the claim in place.
          await finishClaim(state.claim, { phase: "ready" });
          throw error;
        }
      }
    }
    number ??= await findIssue();
    if (!number) throw new Error("Review issue has not been confirmed");
    await finishClaim(state.claim, { phase: "complete", number });
    return record;
  } catch {
    throw new ReviewPendingError(id);
  }

  async function finishClaim(owner, next) {
    await update(async head => {
      const review = await readFile(reviewPath, head);
      if (review?.requestDigest !== requestDigest) throw new Error("Submission review state is unavailable");
      if (review.phase === next.phase && review.number === next.number) return {};
      if (review.phase !== "creating" || review.claim !== owner) throw new Error("Review issue claim changed");
      return { files: [jsonFile(reviewPath, { requestDigest, ...next })] };
    });
  }

  async function findIssue() {
    // Reconciliation after an ambiguous issue response (issue #2). The expected
    // identity comes from the stored repository state at a fresh head, not from
    // memory: the manifest must belong to this ID, and the package must exist at
    // its recorded path.
    const head = await getHead();
    const manifest = await readFile(manifestPath, head);
    const packagePath = `${path}/${manifest?.archive?.filename}`;
    if (manifest?.id !== id || manifest.archive?.filename !== input.filename ||
        manifest.archive?.sha256 !== input.checksum || !/^[0-9a-f]{64}$/u.test(manifest.archive.sha256) ||
        !(await content(packagePath, head))) {
      throw new Error("Stored submission does not match the expected package");
    }
    const expected = { id, package: packagePath, sha256: manifest.archive.sha256 };

    // Bounded search over open and closed issues, by marker only. Titles are
    // ignored. An issue claiming this ID with a different package or checksum, or
    // more than one issue claiming it, makes the association ambiguous: throw and
    // leave the claim for maintainer intervention. Finding nothing is never grounds
    // for another POST after an ambiguous response.
    const since = new Date(Date.parse(manifest.timestamp ?? record.timestamp) - 60_000).toISOString();
    const claimed = [];
    for (let page = 1; page <= 4; page += 1) {
      const issues = await github(`/issues?state=all&sort=created&direction=desc&per_page=100&since=${encodeURIComponent(since)}&page=${page}`);
      if (!Array.isArray(issues)) throw new Error("Unexpected issue listing");
      for (const item of issues) {
        if (item.pull_request || !issueNumber(item.number)) continue;
        const marker = parseReviewMarker(item.body);
        if (marker?.id === id) claimed.push({ number: item.number, marker });
      }
      if (issues.length < 100) break;
      if (page === 4) throw new Error("Issue listing exceeds the reconciliation window");
    }
    if (claimed.length > 1) throw new Error("Multiple review issues claim this submission");
    if (!claimed.length) return undefined;
    const [{ number, marker }] = claimed;
    if (marker.package !== expected.package || marker.sha256 !== expected.sha256) {
      throw new Error("Review issue does not match the stored package or checksum");
    }
    return number;
  }
}

function issueNumber(number) {
  return Number.isSafeInteger(number) && number > 0;
}
