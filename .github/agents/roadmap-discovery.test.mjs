import test from "node:test";
import assert from "node:assert/strict";
import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";

test("discovers unchecked criteria with their stage and owner-review risk", () => {
  const roadmap = [
    "## Stage 0 — Foundation and safe release",
    "- [x] Existing task entry point.",
    "- [ ] Verify repository branch protection / rulesets.",
    "## Stage 2 — Autonomous discovery and planning",
    "- [ ] Research package dependencies and free-tier constraints.",
    "- [ ] Add automatic task generation.",
  ].join("\n");
  const result = discoverUnmetRoadmapItems(roadmap);
  assert.equal(result.total, 3);
  assert.equal(result.owner_review_count, 1);
  assert.deepEqual(result.items.map((item) => item.stage), [
    "Stage 0 — Foundation and safe release",
    "Stage 2 — Autonomous discovery and planning",
    "Stage 2 — Autonomous discovery and planning",
  ]);
  assert.equal(result.items[0].risk, "owner_review");
  assert.equal(result.items[1].risk, "routine");
});

test("bounds output while preserving total and truncation metadata", () => {
  const result = discoverUnmetRoadmapItems("## Stage 1 — Queue\n- [ ] First\n- [ ] Second\n- [ ] Verify branch protection", { limit: 2 });
  assert.equal(result.total, 3);
  assert.equal(result.items.length, 2);
  assert.equal(result.truncated, true);
  assert.equal(result.owner_review_count, 1);
});

test("ignores completed checkboxes and malformed headings", () => {
  const result = discoverUnmetRoadmapItems([
    "## Stage 3 — Resumable execution",
    "- [x] Already done",
    "- [ ]",
    "not a checkbox",
  ].join("\n"));
  assert.equal(result.total, 0);
  assert.deepEqual(result.items, []);
});

test("rejects invalid input and limits", () => {
  assert.throws(() => discoverUnmetRoadmapItems(null), /string/);
  assert.throws(() => discoverUnmetRoadmapItems("", { limit: 0 }), /limit/);
});
