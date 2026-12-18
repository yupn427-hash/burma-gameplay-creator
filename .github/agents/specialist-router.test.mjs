import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { routeSpecialists } from "./specialist-router.mjs";

const registry = JSON.parse(await readFile(new URL("./specialist-registry.json", import.meta.url), "utf8"));

test("routes Voice Over UI and API regression work to relevant specialists without a provider", () => {
  const plan = {
    continue: true,
    goal: "Fix the Voice Over Friendly creator style regression and preserve exact narrator script text.",
    files_to_change: [
      "src/routes/voiceover.test.tsx",
      "src/routes/api.voiceover.test.ts",
    ],
    acceptance_criteria: [
      "Add UI regression tests and API TTS payload tests.",
      "Verify the voice over style is sent separately from script text.",
    ],
  };
  const result = routeSpecialists(plan, registry);
  const ids = result.routed_specialists.map((item) => item.id);
  assert.ok(ids.includes("frontend_mobile"));
  assert.ok(ids.includes("backend_api"));
  assert.ok(ids.includes("test_engineering"));
  assert.equal(result.provider_required, false);
  assert.equal(result.advisory_only, true);
  assert.deepEqual(result.core_agents, [
    "chief",
    "architect",
    "developer",
    "debugger",
    "independent_reviewer",
    "release_coordinator",
  ]);
});

test("routes Agent security, DevOps, documentation and test work from paths and task evidence", () => {
  const plan = {
    continue: true,
    goal: "Audit the Agent Security workflow policy and document the repository engineering architecture.",
    files_to_change: [
      ".github/agents/agent-security-scan.mjs",
      ".github/agents/agent-security-scan.test.mjs",
      "docs/architecture.md",
    ],
    acceptance_criteria: [
      "Add security regression tests and update the architecture documentation.",
      "Preserve least privilege and deterministic QA.",
    ],
  };
  const result = routeSpecialists(plan, registry);
  const ids = result.routed_specialists.map((item) => item.id);
  assert.ok(ids.includes("application_security"));
  assert.ok(ids.includes("devops"));
  assert.ok(ids.includes("documentation"));
  assert.ok(ids.includes("test_engineering"));
  for (const item of result.routed_specialists) {
    assert.ok(item.evidence.length > 0);
    assert.ok(["low", "medium", "high"].includes(item.confidence));
    assert.ok(item.trigger.length > 20);
    assert.ok(item.authority.length > 20);
  }
});

test("does not route specialists from unrelated terms or paths", () => {
  const result = routeSpecialists({
    continue: true,
    goal: "Correct a small typo in a generic copy string.",
    files_to_change: ["src/content/copy.ts"],
    acceptance_criteria: ["The corrected text is displayed."],
  }, registry);
  assert.deepEqual(result.routed_specialists, []);
});

test("rejects malformed plans and protected paths instead of guessing", () => {
  assert.throws(() => routeSpecialists({ continue: false }, registry), /validated, actionable PM plan/);
  assert.throws(() => routeSpecialists({
    continue: true,
    goal: "Change database auth.",
    files_to_change: ["supabase/migrations/001.sql"],
    acceptance_criteria: ["Update the schema."],
  }, registry), /protected or unsupported path/);
});

test("every routed specialist is registered and results are deterministic", () => {
  const plan = {
    continue: true,
    goal: "Improve mobile subtitle editor performance and accessibility.",
    files_to_change: ["src/routes/subtitle.tsx", "e2e/subtitle.spec.ts"],
    acceptance_criteria: ["Add performance and accessibility regression tests."],
  };
  const first = routeSpecialists(plan, registry);
  const second = routeSpecialists(plan, registry);
  assert.deepEqual(first, second);
  const registered = new Set(registry.on_demand_specialists.map((item) => item.id));
  assert.ok(first.routed_specialists.every((item) => registered.has(item.id)));
});
