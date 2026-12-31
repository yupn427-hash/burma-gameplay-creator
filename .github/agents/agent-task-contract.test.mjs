import test from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicPlan } from "./agent-task-contract.mjs";

const owner = "yupn427-hash";
const issue = {
  number: 503,
  title: "Voice Over style metadata regression",
  state: "open",
  user: { login: owner },
};

const trackedFiles = [
  "src/routes/voiceover.test.tsx",
  "src/routes/voiceover.tsx",
  "src/routes/api.voiceover.ts",
  "docs/architecture.md",
  ".github/agents/agent-task-contract.mjs",
];

function contract(overrides = {}) {
  return {
    schema_version: 1,
    issue_number: issue.number,
    issue_title: issue.title,
    goal: "Keep Voice Over narrator script text separate from delivery style metadata.",
    files_to_change: ["src/routes/voiceover.test.tsx"],
    review_files: [
      "src/routes/voiceover.test.tsx",
      "src/routes/voiceover.tsx",
      "src/routes/api.voiceover.ts",
    ],
    acceptance_criteria: [
      "The UI request preserves the exact narrator script.",
      "The API payload sends style separately from speech text.",
    ],
    risk: "low",
    architecture_rationale: "Only the existing Voice Over UI and API request paths need regression coverage.",
    ...overrides,
  };
}

function issueWithContract(value) {
  return {
    ...issue,
    body: "<!-- AGENT_TASK_CONTRACT\n" + JSON.stringify(value, null, 2) + "\n-->",
  };
}

test("builds a provider-free PM plan from a validated owner-authored contract", () => {
  const plan = buildDeterministicPlan(issueWithContract(contract()), trackedFiles, owner);
  assert.equal(plan.continue, true);
  assert.equal(plan.planning_mode, "owner-explicit-contract");
  assert.equal(plan.task_issue_number, issue.number);
  assert.equal(plan.task_issue_title, issue.title);
  assert.equal(plan.files_to_change[0], "src/routes/voiceover.test.tsx");
  assert.ok(plan.review_files.includes("src/routes/voiceover.tsx"));
  assert.equal(plan.acceptance_criteria.length, 2);
  assert.match(plan.task_contract_sha256, /^[a-f0-9]{64}$/);
});

test("returns null for unstructured issues so the optional provider planner can handle them", () => {
  assert.equal(buildDeterministicPlan({ ...issue, body: "A normal unstructured task." }, trackedFiles, owner), null);
});

test("rejects duplicate, malformed or identity-mismatched task contracts", () => {
  const body = issueWithContract(contract()).body;
  assert.throws(() => buildDeterministicPlan({ ...issue, body: body + "\n" + body }, trackedFiles, owner), /exactly one/);
  assert.throws(() => buildDeterministicPlan({ ...issue, body: "<!-- AGENT_TASK_CONTRACT {broken} -->" }, trackedFiles, owner), /valid JSON/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({ issue_number: 999 })), trackedFiles, owner), /identity/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({ issue_title: "Different issue" })), trackedFiles, owner), /identity/);
});

test("requires an open owner-created Issue", () => {
  assert.throws(() => buildDeterministicPlan({
    ...issueWithContract(contract()),
    state: "closed",
  }, trackedFiles, owner), /open owner-created Issue/);
  assert.throws(() => buildDeterministicPlan({
    ...issueWithContract(contract()),
    user: { login: "someone-else" },
  }, trackedFiles, owner), /open owner-created Issue/);
});

test("rejects protected, untracked, duplicate and unreviewed paths", () => {
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({
    files_to_change: [".github/workflows/ai-agent-team.yml"],
    review_files: [".github/workflows/ai-agent-team.yml"],
  })), trackedFiles, owner), /protected or unsupported path/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({
    files_to_change: ["src/new-module.ts"],
    review_files: ["src/new-module.ts"],
  })), trackedFiles, owner), /untracked or missing path/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({
    files_to_change: ["src/routes/voiceover.test.tsx", "src/routes/voiceover.test.tsx"],
  })), trackedFiles, owner), /duplicate paths/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({
    review_files: ["src/routes/voiceover.tsx"],
  })), trackedFiles, owner), /also appear in review_files/);
});

test("rejects invalid risk, architecture rationale and acceptance criteria", () => {
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({ risk: "unknown" })), trackedFiles, owner), /risk must/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({ architecture_rationale: "short" })), trackedFiles, owner), /architecture_rationale/);
  assert.throws(() => buildDeterministicPlan(issueWithContract(contract({ acceptance_criteria: [] })), trackedFiles, owner), /acceptance_criteria/);
});
