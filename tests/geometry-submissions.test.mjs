import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { makeAvailability, makeHandler } from "../src/lib/geometry-submissions/handler.mjs";
import { inspectArchive } from "../src/lib/geometry-submissions/archive.mjs";
import { configuration, storeSubmission } from "../src/lib/geometry-submissions/storage.mjs";
import { authorizeContributor } from "../src/lib/auth/contributor.mjs";
import { fakeSupabase, SHARED_EMAIL, USER } from "./auth-support.mjs";

const filename = "civita_geometry_stepped_prism_fixture.zip";
const root = new URL("./fixtures/geometry/", import.meta.url);
const archive = readFileSync(new URL(filename, root));
const { files } = await inspectArchive(archive);
const definition = JSON.parse(files.get("geometry.json"));
const config = { origin: "https://civita.network", githubToken: "synthetic", rateSecret: "test-only-geometry-secret-at-least-32-chars" };

// Build byte-level test variations without relying on a platform ZIP command.
function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, value, mode = 0o100644] of entries) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(value);
    const compressed = deflateRawSync(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc32(bytes), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(0x0314, 4);
    header.copy(record, 6, 4, 30);
    record.writeUInt32LE((mode << 16) >>> 0, 38);
    record.writeUInt32LE(offset, 42);
    local.push(header, name, compressed);
    central.push(record, name);
    offset += header.length + name.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.reduce((sum, value) => sum + value.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

function formFor(bytes = archive, name = filename) {
  const form = new FormData();
  form.set("archive", new Blob([bytes]), name);
  form.set("fullName", "Synthetic Contributor");
  form.set("email", "contributor@example.test");
  form.set("comments", "Synthetic review comment.");
  form.set("acknowledgment", "accepted");
  return form;
}

const newId = () => "SUB-GEO-2026-" + randomUUID();

function request(form, headers = {}, check = false) {
  return new Request(config.origin + "/api/geometry-submissions" + (check ? "?check=1" : ""), {
    method: "POST", headers: { origin: config.origin, ...(!check && { "Idempotency-Key": newId() }), ...headers }, body: form,
  });
}

function withGeometry(mutator) {
  const copy = structuredClone(definition);
  mutator(copy);
  const changed = new Map(files);
  changed.set("geometry.json", JSON.stringify(copy));
  return zip([...changed]);
}

function mockGitHub(faults = {}) {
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

// A verified contributor session; the identity must never reach stored material.
const ACCOUNT = { userId: "6f1d8c1e-4b7a-4c2e-9a51-0d3c2b1a9e7f", email: "development@civita.test" };
const contributor = async () => ({ allowed: true, identity: ACCOUNT });

function handler(mock, options = {}) {
  return makeHandler({
    getConfig: () => config, authorize: contributor, allow: async () => true,
    persist: (submission, settings) => storeSubmission(submission, settings, mock.fetch),
    ...options,
  });
}

test("stores the v0.2.0 fixture ZIP byte-for-byte with validation metadata and one private issue", async () => {
  const mock = mockGitHub();
  const response = await handler(mock)(request(formFor()));
  assert.equal(response.status, 201, await response.clone().text());
  const { id, name, status, validation } = await response.json();
  assert.match(id, /^SUB-GEO-\d{4}-[\da-f-]{36}$/);
  assert.equal(name, definition.name);
  assert.equal(status, "pending");
  assert.equal(validation.semanticChecks, "passed");
  assert.equal(validation.reportedOfficialValidation, "passed");
  assert.deepEqual(validation.warnings, []);
  const stored = mock.files();
  const acceptPath = "pending/" + id + "/";
  assert.equal(stored.size, 3);
  const reviewState = JSON.parse(stored.get("review-state/" + id + ".json"));
  assert.match(reviewState.requestDigest, /^[a-f0-9]{64}$/u);
  assert.equal(reviewState.number, 1);
  assert.equal(reviewState.phase, "complete");
  assert.deepEqual(stored.get(acceptPath + filename), archive);
  const metadata = stored.get(acceptPath + "submission.json").toString();
  const record = JSON.parse(metadata);
  assert.equal(record.id, id);
  assert.equal(record.acknowledgment.accepted, true);
  assert.equal(record.archive.filename, filename);
  assert.equal(record.archive.sha256, createHash("sha256").update(archive).digest("hex"));
  assert.equal(record.archive.compressedBytes, archive.length);
  assert.equal(record.archive.expandedBytes > archive.length, true);
  assert.equal(record.archive.entryCount, 10);
  assert.deepEqual(record.archive.supportingFiles, { inputs: 1, validation: 2 });
  assert.equal(record.validation.scientificReview, "pending");
  assert.match(record.timestamp, /Z$/);
  assert.doesNotMatch(metadata, /Synthetic Contributor|contributor@example|Synthetic review comment|Transcript fidelity|synthetic-brief/);
  assert.doesNotMatch(metadata, new RegExp(ACCOUNT.userId));
  assert.equal(mock.issues.length, 1);
  const issue = mock.issues[0].body;
  assert.ok(issue.includes(acceptPath + filename) && issue.includes(record.archive.sha256));
  assert.match(issue, /Email: contributor@example\.test/);
  assert.match(issue, /Synthetic review comment/);
  assert.match(issue, /Confirm contribution rights and the applicable license/);
  assert.doesNotMatch(issue, /Transcript fidelity|synthetic-brief|6f1d8c1e|development@civita/);
  assert.ok(mock.urls.every(url => url.startsWith("https://api.github.com/repos/civita-network/civita-geometry-contributions")));
});

test("Check ZIP returns the same scientific checks without acknowledgment, personal data or storage", async t => {
  const mock = mockGitHub();
  const persist = t.mock.fn();
  const form = formFor();
  for (const field of ["fullName", "email", "comments", "acknowledgment"]) form.delete(field);
  const response = await handler(mock, { persist })(request(form, {}, true));
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.name, definition.name);
  assert.equal(result.validation.figureDesignReview, "pending");
  assert.equal(persist.mock.callCount(), 0);
  assert.equal(mock.urls.length, 0);
  form.set("email", "contributor@example.test");
  assert.equal((await handler(mock, { persist })(request(form, {}, true))).status, 422);
  assert.equal(persist.mock.callCount(), 0);
});

test("rejects an archive missing any of the four required root files", async t => {
  for (const path of ["geometry.json", "geometry.tex", "INTERACTION.md", "REPORT.md"]) {
    await t.test(path, async () => {
      const mock = mockGitHub();
      const replaced = new Map(files);
      replaced.delete(path);
      const response = await handler(mock)(request(formFor(zip([...replaced]))));
      assert.equal(response.status, 422);
      assert.equal((await response.json()).error, "Missing required ZIP files: " + path + ".");
      assert.equal(mock.writes(), 0);
    });
  }
});

test("rejects malformed, unsupported, or unsafe archives before any storage", async t => {
  const entries = [...files];
  for (const [label, bytes] of [
    ["malformed ZIP", Buffer.from("invalid ZIP")],
    ["truncated ZIP", archive.subarray(0, -4)],
    ["parent path", zip([...entries, ["../test.txt", "inert fixture"]])],
    ["absolute path", zip([...entries, ["/test.txt", "inert fixture"]])],
    ["ambiguous separator", zip([...entries, ["inputs\\test.txt", "inert fixture"]])],
    ["case-folded duplicate", zip([...entries, ["report.md", "inert fixture"]])],
    ["file and directory collision", zip([...entries, ["inputs/reference.txt", "inert"], ["inputs/reference.txt/test.txt", "inert"]])],
    ["link entry", zip([...entries, ["inputs/link.txt", "inert fixture", 0o120777]])],
    ["unsupported extension", zip([...entries, ["validation/notes.sh", "inert fixture"]])],
    ["nested archive", zip([...entries, ["inputs/other.zip", archive]])],
    ["unexpected root name", zip([...entries, ["README.md", "inert fixture"]])],
    ["unsupported preview payload", zip([...entries.filter(([path]) => path !== "geometry.pdf"), ["geometry.pdf", "inert fixture"]])],
    ["too many entries", zip([...entries, ...Array.from({ length: 128 }, (_, n) => ["inputs/" + n + ".txt", "small"] )])],
    ["expanded limit", zip([...entries, ...Array.from({ length: 3 }, (_, n) => ["inputs/" + n + ".txt", Buffer.alloc(7_000_000, 65)])])],
  ]) {
    await t.test(label, async () => {
      const mock = mockGitHub();
      const response = await handler(mock)(request(formFor(bytes)));
      assert.equal(response.status, 422);
      assert.equal((await response.json()).category, "structure");
      assert.equal(mock.writes(), 0);
    });
  }
});

test("rejects invalid or incompatible definitions by schema and semantic category", async t => {
  const invalidJson = new Map(files).set("geometry.json", "{not JSON");
  for (const [label, bytes, name, category] of [
    ["invalid JSON", zip([...invalidJson]), filename, "structure"],
    ["filename mismatch", archive, "civita_geometry_other.zip", "structure"],
    ["individual file", archive, "geometry.json", "structure"],
    ["allocated identifier", withGeometry(value => { value.geometry_type_id = "GLOB-GEO0001"; }), filename, "structure"],
    ["missing figure", withGeometry(value => { delete value.reference_system.figure; }), filename, "structure"],
    ["invalid operator", withGeometry(value => { value.geometric_constraints[0].operator = "=="; }), filename, "structure"],
    ["unknown parameter in expression", withGeometry(value => { value.geometric_constraints[0].left = "unknown * tread_run"; }), filename, "semantics"],
    ["integer admissibility", withGeometry(value => {
      Object.assign(value.parameters[3], { minimum: 2.1, maximum: 2.9 });
    }), filename, "semantics"],
    ["registered name", withGeometry(value => {
      value.name = "prism";
      value.reference_system.figure.path = "figures/geometries/generated/prism.svg";
    }), "civita_geometry_prism.zip", "semantics"],
    ["modified style", zip([...new Map(files).set("civita_geometry_style.tex", "changed")]), filename, "structure"],
  ]) {
    await t.test(label, async () => {
      const mock = mockGitHub();
      const response = await handler(mock)(request(formFor(bytes, name)));
      assert.equal(response.status, 422);
      assert.equal((await response.json()).category, category);
      assert.equal(mock.writes(), 0);
    });
  }
});

test("classifies incomplete verification separately and leaves scientific review pending", async () => {
  const contents = new Map(files).set("REPORT.md", "Official automated validation status: Incomplete\nPrivate report narrative.");
  contents.set("INTERACTION.md", "Private transcript fixture.");
  contents.set("inputs/private-input.txt", "Private original input fixture.");
  contents.delete("geometry.pdf");
  contents.delete("geometry.svg");
  contents.delete("civita_geometry_style.tex");
  const mock = mockGitHub();
  const response = await handler(mock)(request(formFor(zip([...contents]))));
  assert.equal(response.status, 201, await response.clone().text());
  const { id, validation } = await response.json();
  assert.equal(validation.reportedOfficialValidation, "incomplete");
  assert.equal(validation.semanticChecks, "passed");
  assert.equal(validation.scientificReview, "pending");
  assert.equal(validation.warnings.length, 4);
  assert.ok(validation.warnings.every(({ category }) => category === "verification"));
  const manifest = mock.files().get("pending/" + id + "/submission.json").toString();
  for (const text of [manifest, mock.issues[0].body, JSON.stringify(validation)]) {
    assert.doesNotMatch(text, /Private (report|transcript|original)|private-input/);
  }
});

test("authorization precedes reading the body and consuming rate limits for check and submit", async t => {
  for (const check of [false, true]) {
    for (const status of [401, 403, 503]) {
      const mock = mockGitHub();
      const rate = t.mock.fn(async () => true);
      const req = request(formFor(), {}, check);
      const response = await handler(mock, {
        authorize: async () => ({ allowed: false, status, message: "Contribution access refused." }),
        allow: rate,
      })(req);
      assert.equal(response.status, status);
      assert.equal((await response.json()).authentication, { 401: "required", 403: "verification_required", 503: "unavailable" }[status]);
      assert.equal(req.bodyUsed, false);
      assert.equal(rate.mock.callCount(), 0);
      assert.equal(mock.writes(), 0);
    }
  }
});

test("real authorization guards reject missing, unverified, and revoked sessions", async () => {
  const cases = [
    [fakeSupabase({ user: null }), 401],
    [fakeSupabase({ claims: null }), 401],
    [fakeSupabase({ claims: { sub: "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d" } }), 401],
    [fakeSupabase({ userError: { status: 403, code: "session_not_found" } }), 401],
    [fakeSupabase({ user: { id: USER, email: "a@example.test", email_confirmed_at: null } }), 403],
    [fakeSupabase({ userError: { name: "AuthRetryableFetchError", status: 0 } }), 503],
  ];
  for (const [supabase, status] of cases) {
    const mock = mockGitHub();
    assert.equal((await handler(mock, { authorize: () => authorizeContributor(supabase) })(request(formFor()))).status, status);
    assert.equal(mock.writes(), 0);
  }
});

test("individual and shared contributors can submit while account identifiers stay outside records", async () => {
  for (const supabase of [
    fakeSupabase(),
    fakeSupabase({ user: { id: USER, email: SHARED_EMAIL, email_confirmed_at: "2026-12-01T00:00:00Z" } }),
  ]) {
    const mock = mockGitHub();
    const form = formFor();
    form.delete("fullName");
    form.delete("email");
    form.delete("comments");
    const response = await handler(mock, { authorize: () => authorizeContributor(supabase) })(request(form));
    assert.equal(response.status, 201, await response.clone().text());
    const text = [...mock.files().values()].map(bytes => bytes.toString("latin1")).join("\n") + JSON.stringify(mock.issues);
    assert.ok(!text.includes(USER) && !text.includes(SHARED_EMAIL) && !text.includes("Private contact and comments"));
  }
});

test("rejects unexpected fields, duplicate ZIPs, missing acknowledgment, and oversize uploads", async () => {
  const mock = mockGitHub();
  const submit = handler(mock);
  const duplicate = formFor();
  duplicate.append("archive", new Blob([archive]), filename);
  const individual = formFor();
  individual.set("geometry", "legacy payload");
  const unacknowledged = formFor();
  unacknowledged.delete("acknowledgment");
  for (const form of [duplicate, individual, unacknowledged, formFor(Buffer.alloc(3_800_001))]) {
    assert.equal((await submit(request(form))).status, 422);
  }
  assert.equal((await submit(request(formFor(), { "content-length": "4100000" }))).status, 413);
  assert.equal((await submit(request(new Blob([Buffer.alloc(4_000_001)]), {
    "content-type": "multipart/form-data; boundary=x",
  }))).status, 413);
  assert.equal(mock.urls.length, 0);
});

test("fails closed for wrong origin, unavailable rate limiters and public repositories", async () => {
  const mock = mockGitHub();
  assert.equal((await handler(mock)(request(formFor(), { origin: "https://wrong.example" }))).status, 403);
  assert.equal((await handler(mock, { allow: async () => false })(request(formFor()))).status, 429);
  assert.equal((await handler(mock, { allow: async () => { throw new Error("unavailable"); } })(request(formFor()))).status, 503);
  assert.equal(mock.urls.length, 0);
  for (const options of [{ isPrivate: false }, { tokenWorks: false }]) {
    const rejected = mockGitHub(options);
    assert.equal((await handler(rejected)(request(formFor()))).status, 503);
    assert.equal(rejected.writes(), 0);
    assert.equal(rejected.issues.length, 0);
  }
});

function assertStored(mock, id, reviewCount = 1) {
  const stored = mock.files();
  const path = "pending/" + id + "/";
  assert.equal([...stored.keys()].filter(name => name.startsWith(path)).length, 2);
  const zip = stored.get(path + filename);
  assert.deepEqual(zip, archive);
  assert.equal(JSON.parse(stored.get(path + "submission.json")).archive.sha256, createHash("sha256").update(zip).digest("hex"));
  assert.equal(mock.issues.filter(issue => issue.title.includes(id)).length, reviewCount);
}

function retryable(mock) {
  const id = newId();
  const submit = handler(mock);
  return { id, send: (form = formFor()) => submit(request(form, { "Idempotency-Key": id })) };
}

test("requires a canonical v4 submission ID for uploads, before reading the body or contacting storage", async () => {
  const mock = mockGitHub();
  for (const key of ["", "SUB-GEO-2026-1234", "SUB-GEO-2026-00000000-0000-1000-8000-000000000000"]) {
    const req = request(formFor(), { "Idempotency-Key": key });
    assert.equal((await handler(mock)(req)).status, 400);
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(mock.urls.length, 0);
});

test("concurrent submissions with distinct identifiers retain both packages and issues", async () => {
  const mock = mockGitHub({ collide: true });
  const first = retryable(mock);
  const second = retryable(mock);
  const responses = await Promise.all([first.send(), second.send()]);
  assert.deepEqual(responses.map(response => response.status), [201, 201]);
  assert.equal(mock.files().size, 6);
  assertStored(mock, first.id);
  assertStored(mock, second.id);
  assert.ok(mock.conflicts() > 0);
});

test("exact retry after success returns the original metadata without writing again", async () => {
  const mock = mockGitHub();
  const { id, send } = retryable(mock);
  const initial = await send();
  assert.equal(initial.status, 201);
  const receipt = await initial.json();
  const manifest = mock.files().get("pending/" + id + "/submission.json");
  const writes = mock.writes();
  const retried = await send();
  assert.equal(retried.status, 201);
  assert.deepEqual(await retried.json(), receipt);
  assert.deepEqual(mock.files().get("pending/" + id + "/submission.json"), manifest);
  assert.equal(mock.writes(), writes);
  assert.equal(mock.files().size, 3);
  assertStored(mock, id);
});

test("concurrent requests with the same ID write one package and issue", async () => {
  const mock = mockGitHub({ collide: true });
  const { id, send } = retryable(mock);
  const results = await Promise.all([send(), send()]);
  for (const result of results) {
    assert.ok([201, 503].includes(result.status), await result.clone().text());
    assert.equal((await result.json()).id, id);
  }
  assert.equal((await send()).status, 201);
  assert.equal(mock.files().size, 3);
  assert.equal(mock.issues.length, 1);
  assertStored(mock, id);
});

test("the same submission ID conflicts with changed ZIP bytes or contact details and comments", async () => {
  const mock = mockGitHub();
  const { id, send } = retryable(mock);
  assert.equal((await send()).status, 201);
  const updatedZip = zip([...new Map(files).set("REPORT.md", "A different report.")]);
  const writes = mock.writes();
  const changedName = formFor();
  changedName.set("fullName", "Different Contact");
  const changedEmail = formFor();
  changedEmail.set("email", "another@example.test");
  const changedComments = formFor();
  changedComments.set("comments", "Different comment");
  for (const form of [formFor(updatedZip), changedName, changedEmail, changedComments]) {
    const response = await send(form);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), {
      id, status: "submission_conflict", error: "This submission ID is already associated with a different ZIP or submission details.",
    });
  }
  assert.equal(mock.writes(), writes);
  assertStored(mock, id);
});

test("lost reference and issue responses reconcile to one package and issue", async () => {
  const mock = mockGitHub({ loseUpdateResponse: true, loseIssueResponse: true });
  const { id, send } = retryable(mock);
  assert.equal((await send()).status, 201);
  assert.equal((await send()).status, 201);
  assert.equal(mock.files().size, 3);
  assertStored(mock, id);
});

test("lost write response and failed confirmation preserve the package and ID for retry", async () => {
  const faults = { loseUpdateResponse: true, failConfirmation: true };
  const mock = mockGitHub(faults);
  const { id, send } = retryable(mock);
  const response = await send();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).id, id);
  assertStored(mock, id, 0);
  faults.failConfirmation = false;
  faults.loseUpdateResponse = false;
  assert.equal((await send()).status, 201);
  assert.equal(mock.files().size, 3);
  assertStored(mock, id);
});

test("a definite issue rejection leaves the original package and permits a safe retry", async () => {
  const faults = { failIssues: 422 };
  const mock = mockGitHub(faults);
  const { id, send } = retryable(mock);
  const response = await send();
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.id, id);
  assert.equal(body.status, "review_setup_pending");
  assert.match(body.error, /contact the maintainer/u);
  assertStored(mock, id, 0);
  faults.failIssues = false;
  assert.equal((await send()).status, 201);
  assertStored(mock, id);
});

test("a lost successful issue response with failed lookup is recovered without another POST", async () => {
  const faults = { loseIssueResponse: true, failIssueLookup: true };
  const mock = mockGitHub(faults);
  const { id, send } = retryable(mock);
  const response = await send();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).id, id);
  assertStored(mock, id);
  faults.failIssueLookup = false;
  assert.equal((await send()).status, 201);
  assert.equal(mock.urls.filter(url => url.endsWith("/issues")).length, 1);
  assertStored(mock, id);
});

test("ambiguous issue failure is never repeated automatically when the issue is unconfirmed", async () => {
  const faults = { failIssues: 502 };
  const mock = mockGitHub(faults);
  const { id, send } = retryable(mock);
  assert.equal((await send()).status, 503);
  faults.failIssues = false;
  const response = await send();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).id, id);
  assert.equal(mock.urls.filter(url => url.endsWith("/issues")).length, 1);
  assertStored(mock, id, 0);
});

test("the Stage B flag prevents availability, checking and intake even with other dependencies configured", async t => {
  const env = {
    GEOMETRY_SUBMISSIONS_ENABLED: "0",
    GEOMETRY_GITHUB_TOKEN: "synthetic",
    GEOMETRY_RATE_LIMIT_URL: "https://synthetic.upstash.io/",
    GEOMETRY_RATE_LIMIT_TOKEN: "synthetic",
    GEOMETRY_RATE_LIMIT_SECRET: "x".repeat(32),
  };
  const enabled = configuration({ ...env, GEOMETRY_SUBMISSIONS_ENABLED: "1" });
  assert.ok(enabled);
  const authEnabled = () => true;
  const disabled = () => configuration(env);
  assert.equal((await makeAvailability({ getConfig: disabled, authEnabled })().json()).enabled, false);
  assert.equal((await makeAvailability({ getConfig: () => enabled, authEnabled })().json()).enabled, true);
  assert.equal((await makeAvailability({ getConfig: () => enabled })().json()).enabled, false);
  const authorize = t.mock.fn(contributor);
  const persist = t.mock.fn();
  const handle = makeHandler({ getConfig: disabled, authorize, persist });
  for (const check of [false, true]) {
    const req = request(formFor(), {}, check);
    assert.equal((await handle(req)).status, 503);
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(authorize.mock.callCount(), 0);
  assert.equal(persist.mock.callCount(), 0);
});
