import test from "node:test";
import assert from "node:assert/strict";
import { buildChiefProposalReviewCandidates, createChiefProposalReviewCheckpoint, createChiefIssueCommentArgs } from "./chief-proposal-review-checkpoint.mjs";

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


test("revalidates the same bounded roadmap and maintenance proposal set used by Agent Team", () => {
  const queue = {
    schema_version: 1,
    updated_at: "2026-12-05T07:00:00.000Z",
    tasks: Array.from({ length: 5 }, (_, index) => ({
      id: "blocked-task-" + index,
      title: "Blocked task " + index,
      description: "A blocked task for checkpoint regression coverage.",
      status: "blocked",
      priority: 1,
      dependencies: [],
      attempt_count: 1,
      created_at: "2026-12-05T00:00:00.000Z",
      retry_after: null,
      checkpoint: "Owner-independent blocked task.",
      acceptance_criteria: ["Inspect the blocker."],
    })),
  };
  const roadmapMarkdown = [
    "## Stage 5 — Autonomous release and maintenance",
    ...Array.from({ length: 10 }, (_, index) => "- [ ] Roadmap task " + index),
  ].join("\n");
  const proposals = buildChiefProposalReviewCandidates({
    roadmapMarkdown,
    queue,
  });

  assert.equal(proposals.length, 15);
  assert.equal(proposals.filter((proposal) => proposal.id.startsWith("roadmap-")).length, 10);
  assert.equal(proposals.filter((proposal) => proposal.id.startsWith("maintenance-")).length, 5);

  const checkpoint = createChiefProposalReviewCheckpoint({
    schema_version: 1,
    proposal_decisions: proposals.map((proposal) => ({
      id: proposal.id,
      action: "defer",
      reason: "Deferred by the checkpoint regression test.",
    })),
  }, {
    proposals,
    knownTaskIds: queue.tasks.map((task) => task.id),
    recordedAt: "2026-12-05T07:00:00.000Z",
  });
  const payload = JSON.parse(Buffer.from(checkpoint.encoded, "base64").toString("utf8"));
  assert.equal(payload.decisions.length, 15);
  assert.ok(payload.decisions.some((decision) => decision.id.startsWith("maintenance-")));
});
