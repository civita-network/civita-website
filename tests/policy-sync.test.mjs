import assert from "node:assert/strict";
import test from "node:test";
import { loadPolicyBundle } from "../scripts/sync-policies.mjs";
import { policyDocuments } from "../src/lib/policy-documents.mjs";

const revision = "a".repeat(40);
const release = { CIVITA_POLICY_REVISION: revision };
const draft = { CIVITA_POLICY_REVIEW_REPO: "../civita" };
const approvedMarkdown = "# CIVITA Policy\n\n**Effective date:** 2026-12-15\n\nPolicy text.\n";
const undatedMarkdown = "# CIVITA Policy\n\nPolicy text.\n";

test("an unconfigured build runs without fetching policies", async () => {
  assert.equal(await loadPolicyBundle({}, () => assert.fail("unexpected fetch")), null);
});

test("preview or CI builds reject local draft content", async () => {
  await assert.rejects(loadPolicyBundle({ ...draft, VERCEL: "1" }), /local builds/);
  await assert.rejects(loadPolicyBundle({ ...draft, CI: "true" }), /local builds/);
  await assert.rejects(loadPolicyBundle({ ...draft, ...release }), /either an approved policy revision or local review/);
});

test("a published bundle uses one full revision and accepts an undated Licensing Policy", async () => {
  const retrieved = [];
  const bundle = await loadPolicyBundle(release, (requested, file) => {
    assert.equal(requested, revision);
    retrieved.push(file);
    return file === "LICENSING.md" ? undatedMarkdown : approvedMarkdown;
  });
  assert.deepEqual(retrieved, policyDocuments.map(({ file }) => file));
  assert.equal(bundle.revision, revision);
  assert.equal(bundle.review, false);
  assert.deepEqual(bundle.documents, policyDocuments.map((definition) => ({
    ...definition,
    title: "CIVITA Policy",
    effectiveDate: definition.requiresEffectiveDate ? "2026-12-15" : null,
    markdown: "Policy text.",
  })));
});

test("published builds fail on mutable refs, missing documents, and invalid dates", async () => {
  await assert.rejects(loadPolicyBundle({ CIVITA_POLICY_REVISION: "main" }), /full Git commit SHA/);
  await assert.rejects(loadPolicyBundle(release, (_revision, file) => {
    if (file === "PRIVACY_POLICY.md") throw new Error("HTTP 404");
    return approvedMarkdown;
  }), /HTTP 404/);
  for (const file of ["TERMS_OF_USE.md", "PRIVACY_POLICY.md"]) {
    for (const markdown of [undatedMarkdown, ...["[Date of publication]", "2026-02-30"]
      .map((date) => approvedMarkdown.replace("2026-12-15", date))]) {
      await assert.rejects(
        loadPolicyBundle(release, (_revision, requested) => requested === file ? markdown : approvedMarkdown),
        new RegExp(`${file} needs an approved effective date`),
      );
    }
  }
});
