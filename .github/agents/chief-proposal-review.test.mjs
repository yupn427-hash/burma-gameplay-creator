import test from "node:test";
import assert from "node:assert/strict";
import { validateChiefProposalReview } from "./chief-proposal-review.mjs";

const proposals = [
  { id: "roadmap-stage-2-add-search-a1", title: "Add search", risk: "routine", requires_owner_review: false },
  { id: "roadmap-stage-0-branch-rules-b2", title: "Verify branch rules", risk: "owner_review", requires_owner_review: true },
];
const accepted = {
  id: proposals[0].id,
  action: "accept",
  reason: "Small, independently testable task.",
  description: "Add a focused search filter and unit coverage.",
  acceptance_criteria: ["Search filters the list.", "Empty search restores all items."],
  definition_of_done: ["Focused search tests pass.", "Type-check and lint pass.", "No accessibility regression is introduced."],
  priority: 85,
  dependencies: [],
  estimated_files: 3,
};

test("accepts a bounded routine proposal with explicit criteria and file estimate", () => {
  const result = validateChiefProposalReview([accepted], proposals, ["existing-parent"]);
  assert.equal(result.valid, true);
  assert.equal(result.decisions[0].risk, "routine");
  assert.deepEqual(result.unreviewed_ids, [proposals[1].id]);
});

test("prevents automatic acceptance of owner-review proposals", () => {
  const result = validateChiefProposalReview([
    { ...accepted, id: proposals[1].id },
  ], proposals);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Owner-review proposal cannot be accepted/);
});

test("rejects oversized, underspecified and unknown-dependency tasks", () => {
  const result = validateChiefProposalReview([
    { ...accepted, estimated_files: 6, acceptance_criteria: [], dependencies: ["missing-task"] },
  ], proposals);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /five-file/);
  assert.match(result.errors.join(" "), /acceptance criteria/);
  assert.match(result.errors.join(" "), /unknown dependency/);
});

test("rejects duplicate and unknown decisions", () => {
  const result = validateChiefProposalReview([
    accepted,
    accepted,
    { ...accepted, id: "unknown-proposal" },
  ], proposals);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Duplicate Chief decision/);
  assert.match(result.errors.join(" "), /unknown proposal ID/);
});

test("rejects cyclic or unaccepted proposal dependencies", () => {
  const second = { ...accepted, id: "roadmap-stage-2-add-export-c3", dependencies: [proposals[0].id] };
  const first = { ...accepted, dependencies: [second.id] };
  const result = validateChiefProposalReview([first, second], [...proposals, { id: second.id, risk: "routine" }]);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Cycle detected/);
});

test("treats missing decisions as unreviewed and rejects completion claims", () => {
  const missing = validateChiefProposalReview(undefined, proposals);
  assert.equal(missing.valid, true);
  assert.equal(missing.decisions.length, 0);
  assert.equal(missing.unreviewed_ids.length, 2);
  const claim = validateChiefProposalReview([{ ...accepted, completed: true }], proposals);
  assert.equal(claim.valid, false);
  assert.match(claim.errors.join(" "), /completion\/status claim/);
});

test("requires explicit verifiable definition-of-done checks for accepted proposals", () => {
  const missing = { ...accepted };
  delete missing.definition_of_done;
  const result = validateChiefProposalReview([missing], proposals);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /definition_of_done/);
  const tooMany = { ...accepted, definition_of_done: Array.from({ length: 9 }, (_, i) => "Check " + i) };
  assert.match(validateChiefProposalReview([tooMany], proposals).errors.join(" "), /definition_of_done/);
  const valid = validateChiefProposalReview([accepted], proposals);
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.decisions[0].definition_of_done, accepted.definition_of_done);
});
