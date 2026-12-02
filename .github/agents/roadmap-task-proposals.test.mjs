import test from "node:test";
import assert from "node:assert/strict";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";

const discovery = {
  items: [
    { stage: "Stage 2 — Planning", title: "Add planner task splitting", risk: "routine", requires_owner_review: false },
    { stage: "Stage 0 — Foundation", title: "Verify branch protection", risk: "owner_review", requires_owner_review: true },
  ],
};

test("creates stable advisory proposals without mutating the queue", () => {
  const queue = { tasks: [] };
  const before = JSON.stringify(queue);
  const first = buildRoadmapTaskProposals(discovery, queue);
  const second = buildRoadmapTaskProposals(discovery, queue);
  assert.equal(JSON.stringify(queue), before);
  assert.equal(first.proposed_count, 2);
  assert.equal(first.proposals[0].id, second.proposals[0].id);
  assert.equal(first.proposals[0].priority, 85);
  assert.equal(first.proposals[0].auto_queue_eligible, false);
  assert.equal(first.proposals[0].requires_chief_planning, true);
});

test("flags owner-review proposals and prevents executable queue insertion", () => {
  const result = buildRoadmapTaskProposals(discovery, { tasks: [] });
  const sensitive = result.proposals.find((item) => item.requires_owner_review);
  assert.equal(sensitive.status, "proposed");
  assert.equal(sensitive.risk, "owner_review");
  assert.match(sensitive.blocked_reason, /Owner review/);
  assert.equal(sensitive.auto_queue_eligible, false);
});

test("deduplicates against existing queue tasks, including completed tasks", () => {
  const queue = { tasks: [{ id: "verify-branch-protection", title: "Verify branch protection", status: "completed" }] };
  const result = buildRoadmapTaskProposals(discovery, queue);
  assert.equal(result.proposed_count, 1);
  assert.equal(result.duplicate_count, 1);
  assert.equal(result.duplicates[0].existing_task_id, "verify-branch-protection");
});

test("bounds proposals and reports omitted candidates", () => {
  const many = { items: Array.from({ length: 4 }, (_, index) => ({ stage: "Stage 3 — Execution", title: "Task " + index })) };
  const result = buildRoadmapTaskProposals(many, { tasks: [] }, { limit: 2 });
  assert.equal(result.proposed_count, 2);
  assert.equal(result.truncated, true);
});

test("rejects malformed discovery, queue and limits", () => {
  assert.throws(() => buildRoadmapTaskProposals({}, { tasks: [] }), /discovery/);
  assert.throws(() => buildRoadmapTaskProposals(discovery, {}), /queue/);
  assert.throws(() => buildRoadmapTaskProposals(discovery, { tasks: [] }, { limit: 0 }), /limit/);
});

test("deduplicates repeated roadmap criteria within the same discovery result", () => {
  const repeated = { items: [discovery.items[0], discovery.items[0]] };
  const result = buildRoadmapTaskProposals(repeated, { tasks: [] });
  assert.equal(result.proposed_count, 1);
  assert.equal(result.duplicate_count, 1);
});
