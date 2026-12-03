import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeAvailability, makeHandler } from "../src/lib/geometry-submissions/handler.mjs";
import { configuration, storeSubmission } from "../src/lib/geometry-submissions/storage.mjs";

const root = new URL("./fixtures/geometry/", import.meta.url);
const definition = JSON.parse(readFileSync(new URL("prism.json", root), "utf8"));
const source = readFileSync(new URL("prism.tex", root));
const pdf = readFileSync(new URL("prism.pdf", root));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW9sAAAAASUVORK5CYII=", "base64");
const config = { origin: "https://civita.network", githubToken: "synthetic" };

function attach(form, field, content, filename) {
  form.set(field, new Blob([content]), filename);
}

function formFor(geometry = definition) {
  const form = new FormData();
  form.set("name", "prism");
  form.set("fullName", "Synthetic Contributor");
  form.set("email", "contributor@example.test");
  form.set("comments", "Synthetic regression fixture.");
  form.set("acknowledgment", "accepted");
  attach(form, "geometry", JSON.stringify(geometry), "prism.json");
  attach(form, "figure", source, "prism.tex");
  return form;
}

function request(form, headers = {}) {
  return new Request(config.origin + "/api/geometry-submissions", {
    method: "POST", headers: { origin: config.origin, ...headers }, body: form,
  });
}

function mockGitHub({ isPrivate = true, tokenWorks = true, loseUpdateResponse = false, collide = false, failIssues = false } = {}) {
  let head = "base";
  let sequence = 0;
  let conflicts = 0;
  let writes = 0;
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
      if (relative === "/issues" && options.method === "POST") {
        if (failIssues) return respond({}, 502);
        issues.push(body);
        return respond({ number: issues.length }, 201);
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
        const path = relative.slice(10).split("?")[0];
        const content = blobs.get(current().get(path));
        return content ? respond({ encoding: "base64", content: content.toString("base64") }) : respond({}, 404);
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
      if (loseUpdateResponse) throw new Error("Connection lost after update");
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

test("stores an existing geometry and optional files atomically, with exact bytes and metadata", async () => {
  const mock = mockGitHub();
  const form = formFor();
  attach(form, "pdf", pdf, "prism-review.pdf");
  attach(form, "sketch", png, "original.PNG");
  const response = await handler(mock)(request(form));
  assert.equal(response.status, 201, await response.clone().text());
  const { id, name, status } = await response.json();
  assert.match(id, /^SUB-GEO-\d{4}-[\da-f-]{36}$/);
  assert.equal(status, "pending");
  assert.equal(name, "prism");
  const files = mock.files();
  const dir = `pending/${id}/`;
  assert.equal(files.size, 5);
  assert.equal(files.get(dir + "geometry.json").toString(), JSON.stringify(definition));
  assert.deepEqual(files.get(dir + "geometry.tex"), source);
  assert.deepEqual(files.get(dir + "geometry.pdf"), pdf);
  assert.deepEqual(files.get(dir + "sketch.png"), png);
  const metadata = JSON.parse(files.get(dir + "submission.json"));
  assert.equal(metadata.id, id);
  assert.equal(metadata.contributor, undefined, "contact details are not committed");
  assert.equal(metadata.acknowledgment.accepted, true);
  assert.match(metadata.acknowledgment.text, /^By submitting this contribution, I confirm that I am authorized to share/);
  assert.equal(mock.issues.length, 1);
  assert.match(mock.issues[0].title, new RegExp(`Review geometry contribution ${id} \\(prism\\)`));
  assert.match(mock.issues[0].body, /Email: contributor@example\.test/);
  assert.match(mock.issues[0].body, /Confirm contribution rights and the applicable license/);
  assert.equal(metadata.validation.scientificReview, "pending");
  assert.equal(metadata.files[3].originalFilename, "original.PNG");
  assert.equal(metadata.files[3].sha256, createHash("sha256").update(png).digest("hex"));
  assert.equal(metadata.status, "pending");
  assert.match(metadata.timestamp, /Z$/);
});

test("permits omitted authoritative allocations and accepts simultaneous copies independently", async () => {
  const geometry = structuredClone(definition);
  delete geometry.geometry_type_id;
  delete geometry.reference_system.figure;
  const mock = mockGitHub({ collide: true });
  const submit = handler(mock);
  const responses = await Promise.all([submit(request(formFor(geometry))), submit(request(formFor(geometry)))]);
  assert.deepEqual(responses.map(response => response.status), [201, 201]);
  const ids = await Promise.all(responses.map(async response => (await response.json()).id));
  assert.notEqual(ids[0], ids[1]);
  assert(mock.conflicts() > 0);
  assert.equal(mock.files().size, 6);
  for (const id of ids) assert.equal(mock.files().get(`pending/${id}/geometry.json`).toString(), JSON.stringify(geometry));
});

test("validates names, JSON, structure, semantics, filenames, file content, and size before writing", async () => {
  const cases = [
    ["name", form => form.set("name", "Bad Name"), /lowercase/],
    ["mismatch", form => form.set("name", "other_name"), /must match/],
    ["malformed", form => attach(form, "geometry", "{", "x.json"), /valid UTF-8 JSON/],
    ["schema", form => attach(form, "geometry", '{"name":"prism"}', "x.json"), /Geometry schema/],
    ["semantic", form => {
      const geometry = structuredClone(definition);
      geometry.parameters.push(geometry.parameters[0]);
      attach(form, "geometry", JSON.stringify(geometry), "x.json");
    }, /duplicate independent parameter/],
    ["expression", form => {
      const geometry = structuredClone(definition);
      geometry.derived_parameters = [{ name: "additional", type: "number", description: "Fixture", expression: "unknown + 1", unit: "mm" }];
      attach(form, "geometry", JSON.stringify(geometry), "x.json");
    }, /unknown identifier/],
    ["email", form => form.set("email", "not-an-email"), /valid contributor email/],
    ["acknowledgment missing", form => form.delete("acknowledgment"), /Confirm the contribution acknowledgment/],
    ["acknowledgment value", form => form.set("acknowledgment", "true"), /Confirm the contribution acknowledgment/],
    ["missing", form => form.delete("figure"), /Select a non-empty/],
    ["extension", form => attach(form, "figure", source, "figure.svg"), /must use/],
    ["unsafe filename", form => attach(form, "figure", source, "../figure.tex"), /invalid filename/],
    ["file signature", form => attach(form, "pdf", "not a PDF", "figure.pdf"), /content does not match/],
    ["file length", form => attach(form, "geometry", Buffer.alloc(128_001), "x.json"), /exceeds/],
    ["file total", form => {
      for (const field of ["pdf", "sketch"]) {
        const bytes = Buffer.alloc(1_900_001, 32);
        bytes.write("%PDF-1.7");
        bytes.write("%%EOF", bytes.length - 5);
        attach(form, field, bytes, field + ".pdf");
      }
    }, /combined files/],
  ];
  const mock = mockGitHub();
  for (const [label, change, pattern] of cases) {
    const form = formFor();
    change(form);
    const response = await handler(mock)(request(form));
    assert.equal(response.status, 422, `${label}: ${await response.clone().text()}`);
    assert.match((await response.json()).error, pattern, label);
  }
  assert.equal(mock.writes(), 0);
});

test("fails closed on private storage, authentication, rate limit and origin failures", async () => {
  assert.equal(configuration({}), null);
  assert.equal((await makeHandler()(request(formFor()))).status, 503);
  assert.equal((await makeHandler({ getConfig: () => config })(request(formFor()))).status, 503, "fails closed without an authorization check");
  for (const options of [{ isPrivate: false }, { tokenWorks: false }]) {
    const mock = mockGitHub(options);
    const response = await handler(mock)(request(formFor()));
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /currently unavailable/);
    assert.equal(mock.writes(), 0);
  }
  const mock = mockGitHub();
  assert.equal((await handler(mock, { allow: async () => false })(request(formFor()))).status, 429);
  assert.equal((await handler(mock)(request(formFor(), { origin: "https://wrong.example" }))).status, 403);
  assert.equal((await handler(mock)(request(formFor(), { "content-length": "4100000" }))).status, 413);
  assert.equal((await handler(mock)(request(new Blob([Buffer.alloc(4_000_001)]), {
    "content-type": "multipart/form-data; boundary=example",
  }))).status, 413);
  assert.equal(mock.writes(), 0);
});

test("confirms an ambiguous reference update only when the exact committed manifest is visible", async () => {
  const mock = mockGitHub({ loseUpdateResponse: true });
  const response = await handler(mock)(request(formFor()));
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert(mock.files().has(`pending/${id}/submission.json`));
});

test("submission requires a verified session before any file is read or budget consumed", async () => {
  for (const [status, code] of [[401, "required"], [403, "verification_required"], [503, "unavailable"]]) {
    const mock = mockGitHub();
    let limited = 0;
    let readBody = false;
    const body = new ReadableStream({ pull() { readBody = true; throw new Error("the upload must not be read"); } }, { highWaterMark: 0 });
    const upload = new Request(config.origin + "/api/geometry-submissions", {
      method: "POST", body, duplex: "half",
      headers: { origin: config.origin, "content-type": "multipart/form-data; boundary=example" },
    });
    const response = await handler(mock, {
      authorize: async () => ({ allowed: false, status, message: "denied" }),
      allow: async () => { limited += 1; return true; },
    })(upload);
    assert.equal(response.status, status);
    assert.equal((await response.json()).authentication, code);
    assert.equal(limited, 0, "no submission budget is consumed");
    assert.equal(readBody, false, "no upload is read");
    assert.equal(mock.writes(), 0);
  }
  const thrown = await handler(mockGitHub(), { authorize: async () => { throw new Error("auth down"); } })(request(formFor()));
  assert.equal(thrown.status, 503);
});

test("contact details are optional and no account identity is stored", async () => {
  const mock = mockGitHub();
  const form = formFor();
  form.delete("fullName");
  form.delete("email");
  form.set("comments", "Prepared with the shared development account.");
  const response = await handler(mock)(request(form));
  assert.equal(response.status, 201, await response.clone().text());
  assert.match(mock.issues[0].body, /No contact details were provided/);
  const stored = [...mock.files().values()].map((bytes) => bytes.toString("latin1")).join("\n") + JSON.stringify(mock.issues);
  assert.doesNotMatch(stored, new RegExp(ACCOUNT.userId), "no authentication UUID in scientific files or the review record");
  assert.doesNotMatch(stored, /development@civita\.test/, "no account email");
  const forged = formFor();
  forged.set("userId", ACCOUNT.userId);
  assert.equal((await handler(mockGitHub())(request(forged))).status, 422, "identity fields are refused");
});

test("candidates are written only to the private contributions repository", async () => {
  const mock = mockGitHub();
  assert.equal((await handler(mock)(request(formFor()))).status, 201);
  assert.ok(mock.urls.length > 0);
  for (const url of mock.urls) assert.ok(url.startsWith("https://api.github.com/repos/civita-network/civita-geometry-contributions"), url);
  assert.ok([...mock.files().keys()].every((path) => path.startsWith("pending/")), "candidates stay under pending/");
});

test("a failed review issue does not undo a stored candidate", async () => {
  const mock = mockGitHub({ failIssues: true });
  const response = await handler(mock)(request(formFor()));
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.ok(mock.files().has(`pending/${id}/submission.json`));
  assert.equal(mock.issues.length, 0);
});

test("submissions are available only when storage and authentication are configured", async () => {
  const read = async (options) => (await makeAvailability(options)()).json();
  assert.equal((await read({ getConfig: () => config, authEnabled: () => true })).enabled, true);
  assert.equal((await read({ getConfig: () => config, authEnabled: () => false })).enabled, false);
  assert.equal((await read({ getConfig: () => null, authEnabled: () => true })).enabled, false);
  assert.equal((await read()).enabled, false, "disabled by default");
});

test("the Stage B flag prevents intake even when storage settings and contribution access are available", async t => {
  const env = {
    GEOMETRY_SUBMISSIONS_ENABLED: "0",
    GEOMETRY_GITHUB_TOKEN: "synthetic",
    GEOMETRY_RATE_LIMIT_URL: "https://synthetic.upstash.io/",
    GEOMETRY_RATE_LIMIT_TOKEN: "synthetic",
    GEOMETRY_RATE_LIMIT_SECRET: "x".repeat(32),
  };
  assert.ok(configuration({ ...env, GEOMETRY_SUBMISSIONS_ENABLED: "1" }));
  const getConfig = () => configuration(env);
  const availability = makeAvailability({ getConfig, authEnabled: () => true });
  assert.equal((await availability().json()).enabled, false);
  const authorize = t.mock.fn(async () => ({ allowed: true }));
  const submit = makeHandler({ getConfig, authorize });
  assert.equal((await submit(request(formFor()))).status, 503);
  assert.equal(authorize.mock.callCount(), 0);
});

// The production wiring: authorizeContributor() with the request's Supabase session.
import { authorizeContributor } from "../src/lib/auth/contributor.mjs";
import { fakeSupabase, SHARED_EMAIL, USER } from "./auth-support.mjs";

function withSession(mock, supabase, options = {}) {
  return handler(mock, { authorize: () => authorizeContributor(supabase), ...options });
}

test("verified sessions, including the shared development account, can submit candidates", async () => {
  for (const supabase of [fakeSupabase(), fakeSupabase({ user: { id: USER, email: SHARED_EMAIL, email_confirmed_at: "2026-12-01T00:00:00Z" } })]) {
    const mock = mockGitHub();
    const response = await withSession(mock, supabase)(request(formFor()));
    assert.equal(response.status, 201, await response.clone().text());
    const stored = [...mock.files().values()].map((bytes) => bytes.toString("latin1")).join("\n") + JSON.stringify(mock.issues);
    assert.doesNotMatch(stored, new RegExp(USER));
    assert.doesNotMatch(stored, new RegExp(SHARED_EMAIL.replace(".", "\\.")));
  }
});

test("missing, unverified, forged, revoked, and unavailable sessions are refused", async () => {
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
    const response = await withSession(mock, supabase)(request(formFor()));
    assert.equal(response.status, status);
    assert.equal(mock.writes(), 0);
  }
});
