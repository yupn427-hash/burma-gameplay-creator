import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyValidationFailure,
  decomposeGoalIntoTasks,
  discoverWorkspaceContext,
  extractLocalImports,
  runAutonomousCycle,
  runAutonomousVerificationGate,
} from "./autonomous-agent-loop.mjs";

const SAMPLE_FILES = [
  "src/routes/index.tsx",
  "src/routes/api.agent-tasks.ts",
  "src/routes/api.agent-tasks.test.tsx",
  "src/lib/agent-team-local.ts",
  "src/lib/agent-team-local.test.ts",
  "src/routes/voiceover.tsx",
  "src/routes/voiceover.test.tsx",
  "src/lib/voiceover-local-audio.ts",
  "src/lib/voiceover-audio.ts",
  "src/lib/voiceover-audio.test.ts",
  "src/routes/subtitle-studio.tsx",
  "src/lib/subtitle-local.ts",
  "src/routes/ideas.tsx",
  "src/lib/services.ts",
  "src/routes/encyclopedia.tsx",
  "supabase/migrations/001_init.sql",
  ".github/workflows/ai-agent-team.yml",
  ".github/agents/autonomous-qa-release.mjs",
  ".github/agents/app-route-audit.mjs",
];

test("discoverWorkspaceContext pairs sibling tests and excludes protected paths", () => {
  const result = discoverWorkspaceContext(
    "Improve voiceover audio export reliability and mobile UI",
    SAMPLE_FILES,
  );
  assert.ok(result.primaryFiles.includes("src/routes/voiceover.tsx"));
  assert.ok(result.reviewFiles.includes("src/routes/voiceover.test.tsx"));
  assert.equal(result.readOnlyProtected, false);
  assert.equal(result.requiresOwnerReview, false);
});

test("discoverWorkspaceContext flags Subtitle Studio as read-only protected", () => {
  const result = discoverWorkspaceContext(
    "Check subtitle studio video cover export",
    SAMPLE_FILES,
  );
  assert.equal(result.readOnlyProtected, true);
  assert.equal(result.requiresOwnerReview, true);
  assert.ok(!result.primaryFiles.includes("src/routes/subtitle-studio.tsx"));
  assert.ok(!result.primaryFiles.includes("src/lib/subtitle-local.ts"));
  assert.ok(result.protectedMatches.some((item) => item.file === "src/routes/subtitle-studio.tsx"));
});

test("discoverWorkspaceContext understands Burmese keywords", () => {
  const result = discoverWorkspaceContext(
    "အသံ export လုပ်တဲ့ voiceover studio ကို ပိုမြန်အောင်ပြင်ပါ",
    SAMPLE_FILES,
  );
  assert.ok(result.matchedDomains.includes("voiceover"));
  assert.ok(result.primaryFiles.includes("src/routes/voiceover.tsx"));
});

test("extractLocalImports resolves relative and alias imports against tracked files", () => {
  const trackedSet = new Set(SAMPLE_FILES);
  const content = [
    'import { foo } from "@/lib/agent-team-local";',
    'import { bar } from "./api.agent-tasks";',
    'import { baz } from "./nonexistent";',
  ].join("\n");
  const imports = extractLocalImports("src/routes/index.tsx", content, trackedSet);
  assert.deepEqual(imports.sort(), [
    "src/lib/agent-team-local.ts",
    "src/routes/api.agent-tasks.ts",
  ]);
});

test("classifyValidationFailure never burns attempts on quota exhaustion", () => {
  const result = classifyValidationFailure("HTTP 429 RESOURCE_EXHAUSTED: daily quota limit reached", {
    changedFiles: ["src/routes/voiceover.tsx"],
    attemptCount: 2,
    maxAttempts: 3,
  });
  assert.equal(result.kind, "quota");
  assert.equal(result.consumesAttempt, false);
  assert.equal(result.nextAction, "wait_quota_resume");
});

test("classifyValidationFailure fails closed on security and protected path violations", () => {
  const protectedResult = classifyValidationFailure("edit error", {
    changedFiles: ["src/routes/subtitle-studio.tsx"],
    attemptCount: 0,
  });
  assert.equal(protectedResult.kind, "protected_path");
  assert.equal(protectedResult.retryable, false);
  assert.equal(protectedResult.nextAction, "escalate_owner");

  const secretResult = classifyValidationFailure("Security scan failed: AIzaSyTestKeyValue1234567890", {
    changedFiles: ["src/routes/ideas.tsx"],
    attemptCount: 0,
  });
  assert.equal(secretResult.kind, "security");
  assert.equal(secretResult.retryable, false);
  assert.equal(secretResult.nextAction, "escalate_owner");
});

test("classifyValidationFailure identifies patch, syntax, type, import, and test errors", () => {
  assert.equal(classifyValidationFailure("error: corrupt patch at line 12").kind, "patch_apply");
  assert.equal(classifyValidationFailure("SyntaxError: Unexpected token '}'").kind, "syntax");
  assert.equal(classifyValidationFailure("src/a.ts: error TS2322: Type 'string' is not assignable to type 'number'").kind, "type");
  assert.equal(classifyValidationFailure("Error: Cannot find module './missing'").kind, "import");
  assert.equal(classifyValidationFailure("FAIL src/a.test.ts > AssertionError: expected 1 to equal 2").kind, "test");

  const exhausted = classifyValidationFailure("SyntaxError: Unexpected token", { attemptCount: 2, maxAttempts: 3 });
  assert.equal(exhausted.retryable, false);
  assert.equal(exhausted.nextAction, "escalate_owner");
});

test("decomposeGoalIntoTasks creates bounded <=5-file tasks with verification dependency", () => {
  const plan = decomposeGoalIntoTasks(
    "Improve voiceover audio studio export speed and reliability",
    SAMPLE_FILES,
    { existingTasks: [], maxFilesPerTask: 5, nowIso: "2026-12-20T00:00:00.000Z" },
  );
  assert.ok(plan.tasks.length >= 2);
  for (const task of plan.tasks) {
    assert.ok(task.files_to_change.length <= 5);
  }
  const verifyTask = plan.tasks.at(-1);
  assert.ok(verifyTask.id.startsWith("verify-"));
  assert.ok(verifyTask.dependencies.length >= 1);
  assert.equal(plan.tasks[0].contract.schema_version, 1);
  assert.ok(plan.tasks[0].contract.files_to_change.length >= 1);
});

test("decomposeGoalIntoTasks blocks read-only Subtitle Studio goals for owner review", () => {
  const plan = decomposeGoalIntoTasks(
    "Modify subtitle studio captions layout",
    SAMPLE_FILES,
    { nowIso: "2026-12-20T00:00:00.000Z" },
  );
  assert.equal(plan.tasks.length, 1);
  assert.equal(plan.tasks[0].read_only_protected, true);
  assert.equal(plan.tasks[0].status, "blocked");
  assert.equal(plan.tasks[0].requires_owner_review, true);
  assert.equal(plan.tasks[0].contract, null);
});

test("runAutonomousVerificationGate blocks policy violations, unsafe diffs, and untested criteria", () => {
  const blocked = runAutonomousVerificationGate({
    changedFiles: ["src/routes/subtitle-studio.tsx"],
    diffText: "+++ b/src/routes/ideas.tsx\n@@ -1,0 +1,1 @@\n+const x = eval('1');\n",
    acceptanceCriteria: ["Works"],
    testResults: [],
  });
  assert.equal(blocked.passed, false);
  assert.equal(blocked.gate, "BLOCK");
  assert.equal(blocked.policyViolations.length, 1);
  assert.equal(blocked.securityReport.gate, "BLOCK");
  assert.equal(blocked.acceptanceMatrix.passed, false);

  const passed = runAutonomousVerificationGate({
    changedFiles: ["src/routes/ideas.tsx"],
    diffText: "+++ b/src/routes/ideas.tsx\n@@ -1,0 +1,1 @@\n+export const ok = true;\n",
    acceptanceCriteria: ["Ideas page exports flag"],
    testResults: [{ criterion: "Ideas page exports flag", passed: true, evidence: "vitest passed" }],
  });
  assert.equal(passed.passed, true);
  assert.equal(passed.gate, "PASS");
});

test("runAutonomousCycle runs provider-free audit and planning on this repository", async () => {
  const cycle = await runAutonomousCycle({ mode: "cycle", cwd: process.cwd() });
  assert.equal(cycle.providerRequired, false);
  assert.ok(cycle.auditSummary.routesScanned >= 20);
  assert.ok(cycle.queueSummary.totalTasks >= 1);
  assert.ok(cycle.nextAction && cycle.nextAction.type);

  const planned = await runAutonomousCycle({
    mode: "plan",
    goal: "Improve dashboard agent queue clarity and tests",
    cwd: process.cwd(),
  });
  assert.equal(planned.providerRequired, false);
  assert.ok(planned.plannedTasks.length >= 2);
});
