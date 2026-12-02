import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";

const repository = "https://api.github.com/repos/civita-network/civita-geometry-contributions";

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

// The review issue is the private, editable review record of a candidate. Optional
// contact details are kept only here, never in committed files, so they can be
// removed without rewriting history. No account identifier is ever recorded.
export function reviewIssue(id, submission) {
  const contact = submission.contact
    ? [
        "",
        "### Contact (private, for correspondence about this submission only)",
        ...(submission.contact.name ? [`- Name: ${submission.contact.name}`] : []),
        ...(submission.contact.email ? [`- Email: ${submission.contact.email}`] : []),
      ]
    : ["", "No contact details were provided."];
  return {
    title: `Review geometry contribution ${id} (${submission.name})`,
    body: [
      `Candidate \`${submission.name}\` is stored in \`pending/${id}/\`. It is not part of the authoritative Geometry Library.`,
      "",
      "Automated checks passed: file types and sizes, geometry schema, and library semantics. Scientific and figure design review are pending.",
      "",
      "### Review",
      "- [ ] Inspect the candidate files and `submission.json`.",
      "- [ ] Verify scientific and technical correctness.",
      "- [ ] Check consistency with the authoritative schemas in civita-schema and with existing geometries.",
      "- [ ] Confirm contribution rights and the applicable license.",
      "- [ ] If approved, prepare the change in civita-schema through the established GitHub workflow and link it here.",
      "- [ ] Record the outcome here and close this issue (accepted, revision requested, or declined).",
      ...contact,
    ].join("\n"),
  };
}

export async function storeSubmission(submission, config, fetcher = fetch, log = (message) => console.error(`[geometry] ${message}`)) {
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

  const timestamp = new Date().toISOString();
  const id = `SUB-GEO-${timestamp.slice(0, 4)}-${randomUUID()}`;
  async function recordReview() {
    // A failure here never undoes the stored candidate; reviewers also find
    // candidates under pending/ that lack an issue.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await github("/issues", "POST", reviewIssue(id, submission));
        return id;
      } catch {
        if (deadline.aborted) break;
      }
    }
    log(`review issue not created for ${id}`);
    return id;
  }
  const directory = `pending/${id}`;
  const manifest = JSON.stringify({ id, timestamp, status: "pending", ...submission.metadata }, null, 2) + "\n";
  const files = [...submission.files, { path: "submission.json", bytes: Buffer.from(manifest) }];
  const entries = await Promise.all(files.map(async ({ path, bytes }) => {
    const blob = await github("/git/blobs", "POST", { content: bytes.toString("base64"), encoding: "base64" });
    return { path: `${directory}/${path}`, mode: "100644", type: "blob", sha: blob.sha };
  }));

  const headPath = "/git/ref/heads/main";
  const updatePath = "/git/refs/heads/main";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const head = (await github(headPath)).object.sha;
    const parent = await github(`/git/commits/${head}`);
    const tree = await github("/git/trees", "POST", { base_tree: parent.tree.sha, tree: entries });
    const commit = await github("/git/commits", "POST", {
      message: `Receive geometry contribution ${id}`, tree: tree.sha, parents: [head],
    });
    try {
      const updated = await github(updatePath, "PATCH", { sha: commit.sha, force: false });
      if (updated.object.sha !== commit.sha) throw new Error("Unexpected update result");
      return recordReview();
    } catch (error) {
      // A lost response may follow a successful write. Confirm the exact
      // manifest before acknowledging or attempting another reference update.
      try {
        const stored = await github(`/contents/${directory}/submission.json?ref=main`);
        if (stored.encoding === "base64" && Buffer.from(stored.content, "base64").toString() === manifest) return recordReview();
        throw new Error("Unexpected manifest");
      } catch (lookupError) {
        if (!(lookupError instanceof GitHubError) || lookupError.status !== 404) throw lookupError;
      }
      if (!(error instanceof GitHubError) || ![409, 422].includes(error.status) ||
          (await github(headPath)).object.sha === head) throw error;
    }
  }
  throw new Error("Concurrent storage updates exhausted retries");
}
