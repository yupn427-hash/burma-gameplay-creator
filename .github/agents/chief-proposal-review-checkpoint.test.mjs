import test from "node:test";
import assert from "node:assert/strict";
import { createChiefProposalReviewCheckpoint, createChiefIssueCommentArgs } from "./chief-proposal-review-checkpoint.mjs";
import { buildChiefProposalReviewInput } from "./chief-proposal-review-input.mjs";

const proposals = [
  { id: "roadmap-stage-2-add-search-a1", title: "Add search", risk: "routine", requires_owner_review: false },
  { id: "roadmap-stage-0-branch-rules-b2", title: "Verify branch rules", risk: "owner_review", requires_owner_review: true },
];
const review = {
  schema_version: 1,
  proposal_decisions: [
    {
      id: proposals[0].id,
      action: "accept",
      reason: "Small and independently testable.",
      description: "Add a focused search filter.",
      acceptance_criteria: ["Search filters the list."],
      definition_of_done: ["Focused tests pass.", "Type-check and lint pass."],
      priority: 85,
      dependencies: [],
      estimated_files: 2,
    },
    {
      id: proposals[1].id,
      action: "defer",
      reason: "Requires owner review.",
    },
  ],
};

test("creates a bounded machine-readable checkpoint after trusted revalidation", () => {
  const result = createChiefProposalReviewCheckpoint(review, {
    proposals,
    knownTaskIds: ["existing-task"],
    recordedAt: "2026-12-02T05:00:00.000Z",
  });
  assert.match(result.comment, /Validated Chief roadmap proposal review/);
  assert.match(result.comment, /Accepted: 1/);
  assert.match(result.comment, /Deferred: 1/);
  assert.match(result.comment, /No queue records were created or changed/);
  assert.ok(result.encoded.length > 20);
  const payload = JSON.parse(Buffer.from(result.encoded, "base64").toString("utf8"));
  assert.equal(payload.decisions[0].proposal_title, "Add search");
  assert.equal(payload.decisions[1].proposal_stage, "Uncategorized");
});

test("rejects malformed schema and owner-review acceptance", () => {
  assert.throws(() => createChiefProposalReviewCheckpoint({}, { proposals, knownTaskIds: [] }), /schema/);
  const invalid = {
    ...review,
    proposal_decisions: [{ ...review.proposal_decisions[0], id: proposals[1].id, action: "accept" }],
  };
  assert.throws(() => createChiefProposalReviewCheckpoint(invalid, { proposals, knownTaskIds: [] }), /Owner-review proposal/);
});

test("rejects invalid dependencies and malformed decisions", () => {
  const invalid = {
    schema_version: 1,
    proposal_decisions: [{ ...review.proposal_decisions[0], dependencies: ["missing"] }],
  };
  assert.throws(() => createChiefProposalReviewCheckpoint(invalid, { proposals, knownTaskIds: [] }), /unknown dependency/);
  assert.throws(() => createChiefProposalReviewCheckpoint("{bad json", { proposals, knownTaskIds: [] }), /valid JSON/);
});

test("Chief checkpoint CLI always supplies an explicit repository", () => {
  assert.deepEqual(createChiefIssueCommentArgs("239", "checkpoint", "owner/repo"), ["issue", "comment", "239", "--repo", "owner/repo", "--body", "checkpoint"]);
  assert.throws(() => createChiefIssueCommentArgs("239", "checkpoint", ""), /GITHUB_REPOSITORY/);
  assert.throws(() => createChiefIssueCommentArgs("not-an-issue", "checkpoint", "owner/repo"), /issue number/);
});

test("reconstructs the exact combined roadmap and maintenance proposal families", () => {
  const now = "2026-12-05T08:00:00.000Z";
  const queue = { schema_version: 1, tasks: [
    { id: "stale", title: "Stale task", status: "in_progress", updated_at: "2026-12-05T05:00:00.000Z" },
    { id: "blocked", title: "Blocked task", status: "blocked" },
  ] };
  const roadmapText = [
    "# Roadmap",
    "## Stage 2 — Planning",
    "- [ ] Add a bounded roadmap capability.",
  ].join("\n");
  const input = buildChiefProposalReviewInput({ queue, roadmapText, now });
  assert.equal(input.generated_at, now);
  assert.equal(input.proposals.length, 3);
  assert.ok(input.proposals.some((item) => item.id.startsWith("roadmap-")));
  assert.ok(input.proposals.some((item) => item.signal_type === "stale_in_progress"));
  assert.ok(input.proposals.some((item) => item.signal_type === "blocked_task"));
  assert.deepEqual(input.knownTaskIds, ["stale", "blocked"]);
});

test("persists the exact maintenance evidence snapshot used for Chief proposal review", () => {
  const maintenanceEvidence = {
    schema_version: 1,
    generated_at: "2026-12-05T08:00:00.000Z",
    workflow_history: { failed_deployment: null, flaky_tests: [] },
    dependency_scan: { status: "ok", scanned_packages: 12, advisories: [] },
  };
  const result = createChiefProposalReviewCheckpoint(review, {
    proposals,
    knownTaskIds: [],
    maintenanceEvidence,
    recordedAt: "2026-12-05T08:01:00.000Z",
  });
  const payload = JSON.parse(Buffer.from(result.encoded, "base64").toString("utf8"));
  assert.deepEqual(payload.maintenance_evidence, maintenanceEvidence);
  assert.equal(payload.schema_version, 1);
});
