import test from "node:test";
import assert from "node:assert/strict";
import { validateDeterministicArchitecture } from "./agent-architecture-policy.mjs";

const tracked = [
  "src/routes/page.test.ts",
  "src/routes/page.tsx",
  "src/lib/api.ts",
  "docs/architecture.md",
];

const plan = {
  planning_mode: "owner-explicit-contract",
  task_contract_sha256: "a".repeat(64),
  files_to_change: ["src/routes/page.test.ts"],
  review_files: ["src/routes/page.test.ts", "src/routes/page.tsx", "src/lib/api.ts"],
  architecture_rationale: "The existing route component and API module are the only implementation dependencies.",
  risk: "low",
};

const source = {
  "src/routes/page.test.ts": 'import { Page } from "./page";\n',
  "src/routes/page.tsx": 'import { api } from "../lib/api";\nexport function Page() { return api(); }\n',
  "src/lib/api.ts": "export function api() { return true; }\n",
  "docs/architecture.md": "# Architecture\n",
};

const readFile = (file) => {
  if (!(file in source)) throw new Error("missing file");
  return source[file];
};

test("approves a bounded owner contract when review files and relative imports resolve", () => {
  const result = validateDeterministicArchitecture(plan, tracked, readFile);
  assert.equal(result.breaks_architecture, false, result.reason);
  assert.equal(result.mode, "deterministic-owner-contract");
  assert.equal(result.evidence.length, 3);
  assert.equal(result.requires_owner_review, false);
  assert.equal(result.contract_sha256, "a".repeat(64));
});

test("flags medium risk for explicit owner review while preserving deterministic scope checks", () => {
  const result = validateDeterministicArchitecture({ ...plan, risk: "medium" }, tracked, readFile);
  assert.equal(result.breaks_architecture, false, result.reason);
  assert.equal(result.requires_owner_review, true);
});

test("blocks high-risk contracts from the deterministic approval fast path", () => {
  const result = validateDeterministicArchitecture({ ...plan, risk: "high" }, tracked, readFile);
  assert.equal(result.breaks_architecture, true);
  assert.match(result.reason, /High-risk tasks require a manual architecture decision/);
});

test("rejects unresolved relative imports", () => {
  const result = validateDeterministicArchitecture({
    ...plan,
    review_files: ["src/routes/page.test.ts", "src/routes/page.tsx"],
  }, tracked, (file) => file === "src/routes/page.test.ts" ? 'import "./missing";' : "export const Page = true;");
  assert.equal(result.breaks_architecture, true);
  assert.match(result.reason, /Relative import does not resolve/);
});

test("requires implementation evidence for test-only changes", () => {
  const result = validateDeterministicArchitecture({
    ...plan,
    review_files: ["src/routes/page.test.ts"],
  }, tracked, readFile);
  assert.equal(result.breaks_architecture, true);
  assert.match(result.reason, /production implementation file/);
});

test("rejects protected, untracked and unreadable review files", () => {
  const protectedResult = validateDeterministicArchitecture({
    ...plan,
    review_files: ["src/routes/page.test.ts", ".github/workflows/ci.yml"],
  }, tracked, readFile);
  assert.equal(protectedResult.breaks_architecture, true);
  assert.match(protectedResult.reason, /protected or unsupported/);

  const missingResult = validateDeterministicArchitecture({
    ...plan,
    review_files: ["src/routes/page.test.ts", "src/routes/missing.ts"],
  }, tracked, readFile);
  assert.equal(missingResult.breaks_architecture, true);
  assert.match(missingResult.reason, /not tracked/);
});

test("rejects non-contract plans", () => {
  const result = validateDeterministicArchitecture({ ...plan, planning_mode: "provider-plan" }, tracked, readFile);
  assert.equal(result.breaks_architecture, true);
  assert.match(result.reason, /requires a validated owner-explicit task contract/);
});


test("does not parse code examples embedded in Markdown as repository imports", () => {
  const docsPlan = {
    planning_mode: "owner-explicit-contract",
    files_to_change: ["docs/architecture.md"],
    review_files: ["docs/architecture.md"],
    architecture_rationale: "This task updates only the architecture document and its verified text references.",
    risk: "low",
  };
  const result = validateDeterministicArchitecture(
    docsPlan,
    ["docs/architecture.md"],
    () => 'Example only: import { Missing } from "./not-a-real-module";',
  );
  assert.equal(result.breaks_architecture, false, result.reason);
});


test("requires test evidence for low-risk code changes and escalates medium-risk exceptions", () => {
  const codeOnly = {
    planning_mode: "owner-explicit-contract",
    files_to_change: ["src/routes/page.tsx"],
    review_files: ["src/routes/page.tsx"],
    architecture_rationale: "This task changes one existing route implementation with a narrowly scoped behavioral update.",
    risk: "low",
  };
  const lowRisk = validateDeterministicArchitecture(codeOnly, tracked, readFile);
  assert.equal(lowRisk.breaks_architecture, true);
  assert.match(lowRisk.reason, /require a relevant test file/);

  const mediumRisk = validateDeterministicArchitecture({ ...codeOnly, risk: "medium" }, tracked, readFile);
  assert.equal(mediumRisk.breaks_architecture, false, mediumRisk.reason);
  assert.equal(mediumRisk.requires_owner_review, true);
});
