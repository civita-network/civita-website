// Regression tests for civita-network/civita-website#2: review-issue
// reconciliation must verify the submission identity, package path, and ZIP
// checksum through a versioned marker, never the issue title.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeHandler } from "../src/lib/geometry-submissions/handler.mjs";
import { parseReviewMarker, reviewMarker, storeSubmission } from "../src/lib/geometry-submissions/storage.mjs";
import { mockReviewRepository } from "./support/geometry-github.mjs";

const filename = "civita_geometry_stepped_prism_fixture.zip";
const archive = readFileSync(new URL(`fixtures/geometry/${filename}`, import.meta.url));
const checksum = createHash("sha256").update(archive).digest("hex");
const config = {
  origin: "https://civita.network",
  githubToken: "synthetic",
  rateSecret: "synthetic-rate-secret-0123456789abcdef",
};

function formFor(comments) {
  const form = new FormData();
  form.set("archive", new Blob([archive], { type: "application/zip" }), filename);
  form.set("acknowledgment", "accepted");
  if (comments) form.set("comments", comments);
  return form;
}

function submitter(mock) {
  const handler = makeHandler({
    getConfig: () => config,
    authorize: async () => ({ allowed: true }),
    allow: async () => true,
    persist: (submission, settings) => storeSubmission(submission, settings, mock.fetch),
  });
  return (id, form = formFor()) =>
    handler(new Request(config.origin + "/api/geometry-submissions", {
      method: "POST",
      headers: { origin: config.origin, "Idempotency-Key": id },
      body: form,
    }));
}

const newId = () => "SUB-GEO-2026-" + randomUUID();
const expectedMarker = (id, overrides = {}) => reviewMarker({ id, package: `pending/${id}/${filename}`, sha256: checksum, ...overrides });
// The exact title the workflow gives a review issue, used to build lookalikes.
const titleFor = (id) => `Review geometry contribution ${id} (stepped_prism_fixture)`;
const posts = (mock) => mock.urls.filter((url) => url.endsWith("/issues")).length;

// The review state must stay "creating" with its claim: unresolved, never
// completed, and never released for another POST.
function assertUnresolved(mock, id) {
  const state = mock.reviewState(id);
  assert.equal(state.phase, "creating");
  assert.ok(state.claim);
  assert.equal(state.number, undefined);
}

test("new review issues start with a versioned marker of the submission, package, and checksum", async () => {
  const mock = mockReviewRepository();
  const id = newId();
  assert.equal((await submitter(mock)(id)).status, 201);
  const [issue] = mock.issues;
  assert.equal(issue.title, titleFor(id), "lookalike titles in these tests match the real format");
  assert.equal(issue.body.split("\n")[0], expectedMarker(id));
  assert.deepEqual(parseReviewMarker(issue.body), { id, package: `pending/${id}/${filename}`, sha256: checksum });
  assert.equal(mock.reviewState(id).phase, "complete");
  assert.equal(mock.reviewState(id).number, issue.number);
});

test("the marker parser accepts only a well-formed first-line marker of the supported version", () => {
  const id = newId();
  const marker = expectedMarker(id);
  assert.ok(parseReviewMarker(`${marker}\nbody`));
  assert.ok(parseReviewMarker(`${marker}\r\nbody`), "CRLF line endings");
  for (const body of [
    `Intro\n${marker}`,
    `    ${marker}`,
    marker.replace(":v1 ", ":v2 "),
    marker.replace("}", ""),
    `<!-- civita-geometry-submission:v1 {"id":"${id}"} -->`,
    `<!-- civita-geometry-submission:v1 not-json -->`,
    "",
    null,
  ]) assert.equal(parseReviewMarker(body), null, JSON.stringify(body));
});

test("an edited title still reconciles a lost issue response by its marker", async () => {
  const faults = { loseIssueResponse: true, failIssueLookup: true };
  const mock = mockReviewRepository(faults);
  const id = newId();
  const send = submitter(mock);
  assert.equal((await send(id)).status, 503);
  mock.issues[0].title = "Stepped prism candidate (renamed by reviewer)";
  faults.failIssueLookup = false;
  assert.equal((await send(id)).status, 201);
  assert.equal(posts(mock), 1, "no second POST");
  assert.equal(mock.issues.length, 1);
  assert.equal(mock.reviewState(id).number, mock.issues[0].number);
});

test("a matching title without a valid marker is never associated", async () => {
  const faults = { failIssues: 502 };
  const mock = mockReviewRepository(faults);
  const id = newId();
  mock.issues.push({ number: 1, title: titleFor(id), body: "Created by hand." });
  const send = submitter(mock);
  assert.equal((await send(id)).status, 503);
  faults.failIssues = false;
  const retried = await send(id);
  assert.equal(retried.status, 503);
  assert.equal((await retried.json()).status, "review_setup_pending");
  assert.equal(posts(mock), 1, "the ambiguous POST is never repeated");
  assertUnresolved(mock, id);
});

for (const [label, overrides] of [
  ["identifier", (id) => ({ id: newId(), package: `pending/${id}/${filename}` })],
  ["package path", () => ({ package: `pending/SUB-GEO-2026-${randomUUID()}/${filename}` })],
  ["archive filename", (id) => ({ package: `pending/${id}/other.zip` })],
  ["checksum", () => ({ sha256: "0".repeat(64) })],
]) {
  test(`a matching title with a mismatched ${label} is rejected and leaves the claim unresolved`, async () => {
    const faults = { failIssues: 502 };
    const mock = mockReviewRepository(faults);
    const id = newId();
    const marker = expectedMarker(id, overrides(id));
    mock.issues.push({ number: 1, title: titleFor(id), body: `${marker}\nForged` });
    const send = submitter(mock);
    assert.equal((await send(id)).status, 503);
    faults.failIssues = false;
    assert.equal((await send(id)).status, 503);
    assert.equal(posts(mock), 1);
    assertUnresolved(mock, id);
  });
}

test("two issues claiming one submission are ambiguous and are never completed", async () => {
  const faults = { failIssues: 502 };
  const mock = mockReviewRepository(faults);
  const id = newId();
  const body = `${expectedMarker(id)}\nCopy`;
  mock.issues.push({ number: 1, title: "first copy", body }, { number: 2, title: "second copy", body });
  const send = submitter(mock);
  assert.equal((await send(id)).status, 503);
  faults.failIssues = false;
  assert.equal((await send(id)).status, 503);
  assertUnresolved(mock, id);
});

test("a marker quoted in another submission's comments cannot claim this submission", async () => {
  const faults = { loseIssueResponse: true };
  const mock = mockReviewRepository(faults);
  const send = submitter(mock);
  const victim = newId();
  const attacker = newId();
  faults.loseIssueResponse = false;
  assert.equal((await send(attacker, formFor(`${expectedMarker(victim)}\nInjected marker`))).status, 201);
  faults.loseIssueResponse = true;
  assert.equal((await send(victim)).status, 201, "the victim's own lost issue is still found");
  assert.equal(mock.reviewState(victim).number, mock.issues.find((issue) => issue.title.includes(victim)).number);
  assert.equal(mock.reviewState(attacker).number, mock.issues.find((issue) => issue.title.includes(attacker)).number);
});

test("lost issue responses with concurrent retries create one issue and complete once", async () => {
  const faults = { loseIssueResponse: true, failIssueLookup: true };
  const mock = mockReviewRepository(faults);
  const id = newId();
  const send = submitter(mock);
  assert.equal((await send(id)).status, 503);
  faults.failIssueLookup = false;
  const results = await Promise.all([send(id), send(id), send(id)]);
  for (const result of results) assert.ok([201, 503].includes(result.status), String(result.status));
  assert.ok(results.some((result) => result.status === 201));
  assert.equal((await send(id)).status, 201);
  assert.equal(posts(mock), 1);
  assert.equal(mock.issues.length, 1);
  assert.equal(mock.reviewState(id).phase, "complete");
  assert.equal(mock.reviewState(id).number, mock.issues[0].number);
});

test("concurrent first submissions with one ID create exactly one package and one issue", async () => {
  const mock = mockReviewRepository({ collide: true });
  const id = newId();
  const send = submitter(mock);
  const results = await Promise.all([send(id), send(id)]);
  for (const result of results) assert.ok([201, 503].includes(result.status));
  assert.equal((await send(id)).status, 201);
  assert.equal(mock.issues.length, 1);
  const stored = [...mock.files().keys()].filter((path) => path.startsWith(`pending/${id}/`));
  assert.deepEqual(stored.sort(), [`pending/${id}/${filename}`, `pending/${id}/submission.json`]);
  assert.deepEqual(mock.files().get(`pending/${id}/${filename}`), archive, "byte-for-byte");
  assert.equal(JSON.parse(mock.files().get(`pending/${id}/submission.json`)).archive.sha256, checksum);
});

test("a stored manifest that no longer matches the package blocks reconciliation", async () => {
  const faults = { loseIssueResponse: true, failIssueLookup: true };
  const mock = mockReviewRepository(faults);
  const id = newId();
  const send = submitter(mock);
  assert.equal((await send(id)).status, 503);
  mock.removeFile(`pending/${id}/${filename}`);
  faults.failIssueLookup = false;
  assert.equal((await send(id)).status, 503);
  assertUnresolved(mock, id);
  assert.equal(posts(mock), 1);
});
