// In-memory model of the private review repository's GitHub REST API, shared by
// the geometry submission suites. It enforces non-forced reference updates,
// head-pinned reads, and the faults the reconciliation logic must survive:
// lost reference and issue responses, failed lookups, and racing writers.
import assert from "node:assert/strict";

export function mockReviewRepository(faults = {}) {
  const { isPrivate = true, tokenWorks = true, collide = false } = faults;
  let head = "base";
  let sequence = 0;
  let conflicts = 0;
  let writes = 0;
  let failedCheck = false;
  let initialReads = 0;
  const barrier = Promise.withResolvers();
  const blobs = new Map();
  const trees = new Map([["base-tree", new Map()]]);
  const commits = new Map([["base", { tree: { sha: "base-tree" }, parents: [] }]]);
  const respond = (value, status = 200) => Response.json(value, { status });
  const issues = [];
  const urls = [];
  const current = () => trees.get(commits.get(head).tree.sha);
  const sha = () => String(++sequence);
  return {
    files: () => new Map([...current()].map(([name, blob]) => [name, blobs.get(blob)])),
    reviewState: (id) => JSON.parse(blobs.get(current().get(`review-state/${id}.json`)).toString("utf8")),
    // Simulates a damaged package by committing its removal outside the workflow.
    removeFile(path) {
      const tree = new Map(current());
      tree.delete(path);
      const treeId = sha();
      trees.set(treeId, tree);
      const commitId = sha();
      commits.set(commitId, { tree: { sha: treeId }, parents: [head] });
      head = commitId;
    },
    issues,
    urls,
    conflicts: () => conflicts,
    writes: () => writes,
    async fetch(url, options) {
      urls.push(url);
      const relative = url.split("/civita-geometry-contributions")[1];
      const body = options.body && JSON.parse(options.body);
      if (!tokenWorks) return respond({}, 401);
      if (relative.startsWith("/issues?") && options.method === "GET") {
        return faults.failIssueLookup ? respond({}, 502) : respond(issues);
      }
      if (relative === "/issues" && options.method === "POST") {
        if (faults.failIssues) return respond({}, faults.failIssues);
        const issue = { ...body, number: issues.length + 1 };
        issues.push(issue);
        if (faults.loseIssueResponse) throw new Error("Connection lost after creating issue");
        return respond(issue, 201);
      }
      if (relative === "") return respond({
        full_name: "civita-network/civita-geometry-contributions",
        private: isPrivate, visibility: isPrivate ? "private" : "public", default_branch: "main",
      });
      if (relative === "/git/ref/heads/main") {
        const observed = head;
        if (collide && initialReads < 2) {
          initialReads++;
          if (initialReads === 2) barrier.resolve();
          await barrier.promise;
        }
        return respond({ object: { sha: observed } });
      }
      if (relative.startsWith("/contents/")) {
        if (faults.failConfirmation && failedCheck) return respond({}, 502);
        const [path, query] = relative.slice(10).split("?");
        const snapshot = trees.get(commits.get(new URLSearchParams(query).get("ref"))?.tree.sha);
        assert.ok(snapshot, "lookup is pinned to a real Git commit");
        const content = blobs.get(snapshot.get(path));
        if (content) return respond({ encoding: "base64", content: content.toString("base64") });
        if ([...snapshot.keys()].some(name => name.startsWith(path + "/"))) return respond([]);
        return respond({}, 404);
      }
      if (!body) return respond(commits.get(relative.split("/").at(-1)));
      writes++;
      if (relative === "/git/blobs") {
        const id = sha();
        blobs.set(id, Buffer.from(body.content, "base64"));
        return respond({ sha: id });
      }
      if (relative === "/git/trees") {
        const id = sha();
        const tree = new Map(trees.get(body.base_tree));
        for (const { path, sha } of body.tree) tree.set(path, sha);
        trees.set(id, tree);
        return respond({ sha: id });
      }
      if (relative === "/git/commits") {
        const id = sha();
        commits.set(id, { tree: { sha: body.tree }, parents: body.parents });
        return respond({ sha: id });
      }
      assert.equal(relative, "/git/refs/heads/main");
      assert.equal(body.force, false);
      if (commits.get(body.sha).parents[0] !== head) {
        conflicts++;
        return respond({}, 422);
      }
      head = body.sha;
      if (faults.loseUpdateResponse) {
        failedCheck = true;
        throw new Error("Connection lost after update");
      }
      return respond({ object: { sha: head } });
    },
  };
}
