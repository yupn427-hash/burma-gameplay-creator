import test from "node:test";
import assert from "node:assert/strict";
import { reconcileChiefProposalReview } from "./chief-proposal-queue.mjs";
import { reconcileQueue } from "./reconcile-agent-queue.mjs";
import { validateChiefProposalReview } from "./chief-proposal-review.mjs";
import { buildMaintenanceTaskProposals } from "./maintenance-task-proposals.mjs";

const roadmap = [
  "# Roadmap",
  "## Stage 2 — Autonomous discovery and planning",
  "- [ ] Add a bounded research cache.",
  "- [ ] Add routine planning telemetry.",
  "## Stage 0 — Foundation and safe release",
  "- [ ] Verify repository branch protection / rulesets and required check policy.",
].join("\n");
const seedQueue = () => ({
  schema_version: 1,
  updated_at: "2026-12-02T00:00:00.000Z",
  tasks: [{
    id: "existing-task",
    title: "Existing task",
    description: "Existing task description",
    status: "queued",
    priority: 20,
    dependencies: [],
    attempt_count: 0,
    created_at: "2026-12-01T00:00:00.000Z",
    retry_after: null,
    checkpoint: "Waiting",
    acceptance_criteria: ["Existing task works"],
  }],
});
const proposals = [
  { id: "roadmap-stage-2-autonomous-discovery-and-planning-add-a-6gsth9", title: "Add a bounded research cache.", stage: "Stage 2 — Autonomous discovery and planning", risk: "routine" },
  { id: "roadmap-stage-2-autonomous-discovery-and-planning-add-r-41qm3a", title: "Add routine planning telemetry.", stage: "Stage 2 — Autonomous discovery and planning", risk: "routine" },
];
function checkpoint(decisions, {
  user = "github-actions[bot]",
  userType = "Bot",
  recordedAt = "2026-12-02T01:00:00.000Z",
  maintenanceEvidence = null,
} = {}) {
  const payload = Buffer.from(JSON.stringify({
    schema_version: 1,
    recorded_at: recordedAt,
    maintenance_evidence: maintenanceEvidence,
    decisions,
    unreviewed_ids: [],
  })).toString("base64");
  return [{
    id: 9001,
    user: { login: user, type: userType },
    created_at: recordedAt,
    body: "<!-- agent-chief-review-v1:" + payload + " -->\nValidated Chief roadmap proposal review",
  }];
}
const accepted = {
  id: proposals[0].id,
  proposal_title: proposals[0].title,
  action: "accept",
  reason: "Small and independently testable.",
  description: "Add a bounded research cache with a deterministic key and safe size limit.",
  acceptance_criteria: ["Cache keys are deterministic.", "Entries are bounded and expire."],
  definition_of_done: ["Focused tests pass.", "Type-check and lint pass.", "No security regression is introduced."],
  priority: 85,
  dependencies: ["existing-task"],
  estimated_files: 2,
};

test("imports a trusted Chief-approved routine proposal into the durable queue", () => {
  const result = reconcileChiefProposalReview(seedQueue(), checkpoint([accepted]), {
    roadmapMarkdown: roadmap,
    issueNumber: 42,
    now: Date.parse("2026-12-02T02:00:00.000Z"),
  });
  assert.deepEqual(result.addedTaskIds, [accepted.id]);
  const task = result.queue.tasks.find((item) => item.id === accepted.id);
  assert.equal(task.status, "queued");
  assert.equal(task.priority, 85);
  assert.deepEqual(task.dependencies, ["existing-task"]);
  assert.deepEqual(task.acceptance_criteria, accepted.acceptance_criteria);
  assert.deepEqual(task.definition_of_done, accepted.definition_of_done);
  assert.equal(task.source_proposal_kind, "roadmap");
  assert.equal(task.source_review_issue, "42");
  assert.equal(task.source_review_comment_id, "9001");
});

test("does not trust user-authored or non-Bot lookalike checkpoint comments", () => {
  const result = reconcileChiefProposalReview(seedQueue(), checkpoint([accepted], { user: "some-user" }), {
    roadmapMarkdown: roadmap,
  });
  assert.deepEqual(result.addedTaskIds, []);
  assert.equal(result.queue.tasks.length, 1);
  const spoofedType = reconcileChiefProposalReview(seedQueue(), checkpoint([accepted], { userType: "User" }), { roadmapMarkdown: roadmap });
  assert.deepEqual(spoofedType.addedTaskIds, []);
  assert.equal(spoofedType.queue.tasks.length, 1);
});

test("is idempotent when the same accepted checkpoint is reconciled twice", () => {
  const first = reconcileChiefProposalReview(seedQueue(), checkpoint([accepted]), {
    roadmapMarkdown: roadmap,
    now: Date.parse("2026-12-02T02:00:00.000Z"),
  });
  const second = reconcileChiefProposalReview(first.queue, checkpoint([accepted]), {
    roadmapMarkdown: roadmap,
    now: Date.parse("2026-12-02T03:00:00.000Z"),
  });
  assert.deepEqual(second.addedTaskIds, []);
  assert.equal(second.queue.tasks.length, first.queue.tasks.length);
});

test("rejects an accepted owner-review proposal", () => {
  const ownerReview = {
    ...accepted,
    id: "roadmap-stage-0-foundation-and-safe-release-verify-repo-udz4e8",
    proposal_title: "Verify repository branch protection / rulesets and required check policy.",
    dependencies: [],
  };
  const result = reconcileChiefProposalReview(seedQueue(), checkpoint([ownerReview]), {
    roadmapMarkdown: roadmap,
  });
  assert.deepEqual(result.addedTaskIds, []);
  assert.equal(result.queue.tasks.length, 1);
  assert.match(result.skipped, /stale|trusted validation|Owner-review/i);
});

test("fails closed when an accepted proposal is no longer on the trusted roadmap", () => {
  const result = reconcileChiefProposalReview(seedQueue(), checkpoint([accepted]), {
    roadmapMarkdown: "# Roadmap\n## Stage 2 — Autonomous discovery and planning\n- [x] Add a bounded research cache.",
  });
  assert.deepEqual(result.addedTaskIds, []);
  assert.equal(result.queue.tasks.length, 1);
  assert.match(result.skipped, /stale or absent/);
});

test("rejects dependency cycles without mutating the input queue", () => {
  const a = { ...accepted, dependencies: [proposals[1].id] };
  const b = {
    ...accepted,
    id: proposals[1].id,
    proposal_title: proposals[1].title,
    dependencies: [proposals[0].id],
  };
  const queue = seedQueue();
  const result = reconcileChiefProposalReview(queue, checkpoint([a, b]), { roadmapMarkdown: roadmap });
  assert.deepEqual(result.addedTaskIds, []);
  assert.equal(queue.tasks.length, 1);
  assert.match(result.skipped, /cycle/i);
});

test("does not exceed the bounded queue capacity", () => {
  const queue = seedQueue();
  for (let index = 0; index < 99; index++) {
    queue.tasks.push({
      id: "filler-task-" + index,
      title: "Filler " + index,
      description: "Filler task",
      status: "completed",
      priority: 1,
      dependencies: [],
      attempt_count: 0,
      created_at: "2026-12-01T00:00:00.000Z",
      retry_after: null,
      checkpoint: "Done",
      acceptance_criteria: ["Filler done"],
      evidence: "Verified",
    });
  }
  const result = reconcileChiefProposalReview(queue, checkpoint([accepted]), { roadmapMarkdown: roadmap });
  assert.deepEqual(result.addedTaskIds, []);
  assert.equal(result.queue.tasks.length, 100);
  assert.match(result.skipped, /exceed/);
});

test("queue dispatcher imports the checkpoint before selecting the next ready task", async () => {
  const queue = {
    schema_version: 1,
    tasks: [{
      id: "current-task",
      title: "Current task",
      description: "Current task description",
      status: "in_progress",
      priority: 30,
      dependencies: [],
      attempt_count: 1,
      created_at: "2026-12-01T00:00:00.000Z",
      retry_after: null,
      checkpoint: "Running",
      issue_url: "https://github.com/acme/repo/issues/42",
      acceptance_criteria: ["Current task works"],
    }],
  };
  const comments = checkpoint([{ ...accepted, dependencies: [] }]);
  const result = await reconcileQueue(queue, {
    roadmapMarkdown: roadmap,
    getIssueComments: async () => comments,
    getPullRequest: async () => { throw new Error("No PR evidence should be fetched."); },
    now: Date.parse("2026-12-02T02:00:00.000Z"),
  });
  assert.equal(result.changed, 1);
  assert.ok(result.queue.tasks.some((task) => task.id === accepted.id && task.status === "queued"));
  assert.equal(result.queue.tasks.find((task) => task.id === "current-task").status, "in_progress");
});

test("accepted Chief decisions require explicit definition-of-done checks", () => {
  const missing = { ...accepted };
  delete missing.definition_of_done;
  const proposalsNow = [
    { id: proposals[0].id, title: proposals[0].title, risk: "routine" },
    { id: proposals[1].id, title: proposals[1].title, risk: "routine" },
  ];
  const invalid = validateChiefProposalReview([missing], proposalsNow, ["existing-task"]);
  assert.equal(invalid.valid, false);
  assert.match(invalid.errors.join(" "), /definition_of_done/);
  const valid = validateChiefProposalReview([accepted], proposalsNow, ["existing-task"]);
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.decisions[0].definition_of_done, accepted.definition_of_done);
});

test("imports a fresh Chief-approved maintenance proposal with source evidence and DoD", () => {
  const queue = seedQueue();
  queue.tasks.push({
    id: "blocked-source", title: "Blocked source", description: "Needs diagnosis", status: "blocked",
    priority: 70, dependencies: [], attempt_count: 3, created_at: "2026-12-01T00:00:00.000Z",
    retry_after: null, checkpoint: "Build failure", acceptance_criteria: ["Root cause is identified"], risk: "routine",
  });
  const now = Date.parse("2026-12-02T02:00:00.000Z");
  const proposal = buildMaintenanceTaskProposals({ queue, now: new Date(now).toISOString() }).proposals
    .find((item) => item.source_task_id === "blocked-source");
  assert.ok(proposal);
  const decision = {
    ...accepted, id: proposal.id, proposal_title: proposal.title, dependencies: [],
    description: "Diagnose the blocked source task and document the minimal safe repair.",
  };
  const result = reconcileChiefProposalReview(queue, checkpoint([decision]), {
    roadmapMarkdown: roadmap, issueNumber: 43, now,
  });
  assert.deepEqual(result.addedTaskIds, [proposal.id]);
  const imported = result.queue.tasks.find((item) => item.id === proposal.id);
  assert.equal(imported.source_proposal_kind, "maintenance");
  assert.equal(imported.source_task_id, "blocked-source");
  assert.equal(imported.signal_type, "blocked_task");
  assert.equal(imported.maintenance_signal_key, proposal.maintenance_signal_key);
  assert.deepEqual(imported.definition_of_done, decision.definition_of_done);
  assert.equal(imported.status, "queued");
});

test("does not import a maintenance proposal after its source signal has resolved", () => {
  const queue = seedQueue();
  queue.tasks.push({
    id: "resolved-source", title: "Resolved source", description: "Previously blocked", status: "blocked",
    priority: 70, dependencies: [], attempt_count: 2, created_at: "2026-12-01T00:00:00.000Z",
    retry_after: null, checkpoint: "Build failure", acceptance_criteria: ["Root cause is identified"], risk: "routine",
  });
  const now = Date.parse("2026-12-02T02:00:00.000Z");
  const proposal = buildMaintenanceTaskProposals({ queue, now: new Date(now).toISOString() }).proposals
    .find((item) => item.source_task_id === "resolved-source");
  const decision = { ...accepted, id: proposal.id, proposal_title: proposal.title, dependencies: [] };
  const resolved = structuredClone(queue);
  resolved.tasks.find((item) => item.id === "resolved-source").status = "completed";
  const result = reconcileChiefProposalReview(resolved, checkpoint([decision]), { roadmapMarkdown: roadmap, now });
  assert.deepEqual(result.addedTaskIds, []);
  assert.match(result.skipped, /stale or absent/);
});

test("imports a Chief-approved external maintenance proposal only while its evidence is current", () => {
  const queue = seedQueue();
  const now = Date.parse("2026-12-02T02:00:00.000Z");
  const evidence = {
    schema_version: 1,
    generated_at: new Date(now).toISOString(),
    workflow_history: {
      available: true,
      attempt_history_available: true,
      flaky_tests: [],
      failed_deployment: {
        run_id: 808,
        run_number: 808,
        head_sha: "failed-deploy-sha",
        conclusion: "failure",
        url: "https://github.com/acme/repo/actions/runs/808",
      },
      flaky_tests: [],
    },
    dependency_scan: { status: "ok", advisories: [] },
  };
  const proposal = buildMaintenanceTaskProposals({ queue, evidence, now: new Date(now).toISOString() })
    .proposals.find((item) => item.signal_type === "failed_deployment");
  assert.ok(proposal);
  const decision = {
    ...accepted,
    id: proposal.id,
    proposal_title: proposal.title,
    dependencies: [],
    description: "Inspect the exact failed deployment and document the first failing step.",
  };
  const comments = checkpoint([decision], { maintenanceEvidence: evidence });
  const imported = reconcileChiefProposalReview(queue, comments, {
    roadmapMarkdown: roadmap,
    maintenanceEvidence: evidence,
    issueNumber: 44,
    now,
  });
  assert.deepEqual(imported.addedTaskIds, [proposal.id]);
  const task = imported.queue.tasks.find((item) => item.id === proposal.id);
  assert.equal(task.source_proposal_kind, "maintenance");
  assert.equal(task.source_evidence_id, "workflow-run:808");
  assert.equal(task.signal_type, "failed_deployment");
  assert.equal(task.maintenance_signal_key, proposal.maintenance_signal_key);

  const resolvedEvidence = {
    ...evidence,
    workflow_history: { failed_deployment: null, flaky_tests: [] },
  };
  const rejected = reconcileChiefProposalReview(queue, comments, {
    roadmapMarkdown: roadmap,
    maintenanceEvidence: resolvedEvidence,
    now,
  });
  assert.deepEqual(rejected.addedTaskIds, []);
  assert.match(rejected.skipped, /stale or absent/);
});
