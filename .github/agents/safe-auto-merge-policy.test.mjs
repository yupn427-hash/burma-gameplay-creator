import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const workflowUrl = new URL("../workflows/ai-agent-safe-auto-merge.yml", import.meta.url);
const workflow = await readFile(workflowUrl, "utf8");
const permissionsBlock = workflow.match(/^permissions:\n((?:[ \t].*\n)+)/m)?.[1] ?? "";

describe("AI Agent Safe Auto-Merge workflow guardrails", () => {
  it("does not have permissions capable of merging or writing repository contents", () => {
    assert.match(workflow, /permissions:\s*\n\s*contents:\s*read\s*\n\s*pull-requests:\s*read\s*\n\s*issues:\s*write\s*\n\s*actions:\s*read/);
    assert.doesNotMatch(permissionsBlock, /^\s*(?:contents|pull-requests):\s*write\s*$/m);
  });

  it("binds the originating run metadata to its exact run, branch, and full commit SHA", () => {
    assert.match(workflow, /META_RUN_ID.*RUN_ID/);
    assert.match(workflow, /agents\/\[a-z0-9-\]\+\-/);
    assert.match(workflow, /TESTED_SHA.*\[0-9a-f\]\{40\}/);
    assert.match(workflow, /META_RUN_ID.*\|\|.*BRANCH.*\|\|.*TESTED_SHA/);
  });

  it("requires exactly one open, non-draft PR targeting main at the tested SHA", () => {
    assert.match(workflow, /COUNT.*-ne 1/);
    assert.match(workflow, /BASE.*main/);
    assert.match(workflow, /DRAFT.*true/);
    assert.match(workflow, /CURRENT_SHA.*TESTED_SHA/);
    assert.match(workflow, /No merge\./);
  });

  it("rejects fork PRs and PRs not based on main", () => {
    assert.match(workflow, /HEAD_REPO.*REPO/);
    assert.match(workflow, /BASE_REF.*main/);
    assert.match(workflow, /Cross-repository or non-main PR rejected/);
  });

  it("enforces a maximum of five changed files and a narrow path allowlist", () => {
    assert.match(workflow, /COUNT.*-gt 5/);
    assert.match(workflow, /docs\/\*\.md/);
    assert.match(workflow, /src\/components\/app\/\*\|src\/components\/ui\/\*\|src\/routes\/\*\|src\/lib\/\*\|src\/styles\.css/);
    assert.doesNotMatch(workflow, /package\.json|bun\.lock|vite\.config|tsconfig|\.github\/workflows/);
    assert.match(workflow, /\.github\/agents\/\[a-z0-9-\]\+/);
    assert.match(workflow, /High-risk or out-of-scope path/);
  });

  it("screens added diff lines for sensitive runtime capabilities", () => {
    assert.match(workflow, /gh pr diff/);
    assert.match(workflow, /fetch\[\[:space:\]\]\*\\\(/);
    assert.match(workflow, /dangerouslySetInnerHTML/);
    assert.match(workflow, /Authorization\|Bearer/);
  });

  it("requires CI and Browser E2E on the exact tested SHA and the matching PR", () => {
    assert.match(workflow, /REQUIRED=\("CI" "Browser E2E"\)/);
    assert.match(workflow, /head_sha=\$TESTED_SHA/);
    assert.match(workflow, /\.event == "pull_request"/);
    assert.match(workflow, /\.number == \$pr/);
    assert.match(workflow, /STATUS.*success/);
    assert.match(workflow, /action_required/);
  });

  it("fails closed when required validation does not finish successfully", () => {
    assert.match(workflow, /for attempt in \{1\.\.24\}/);
    assert.match(workflow, /Timed out waiting for required PR validations/);
    assert.match(workflow, /Refusing auto-merge/);
  });

  it("revalidates the live PR head after required checks and before owner approval", () => {
    const checksIndex = workflow.indexOf("      - name: Wait for all PR validation checks on the exact tested commit");
    const finalHeadIndex = workflow.indexOf("      - name: Revalidate final PR head against tested SHA");
    const approvalIndex = workflow.indexOf("      - name: Require owner manual approval (never auto-merge)");
    assert.ok(checksIndex >= 0 && finalHeadIndex > checksIndex && approvalIndex > finalHeadIndex);
    assert.match(workflow, /gh api "repos\/\$REPO\/pulls\/\$PR_NUMBER" --jq '\.head\.sha \/\/ empty'/);
    assert.match(workflow, /FINAL_HEAD_SHA.*\[0-9a-f\]\{40\}/);
    assert.match(workflow, /FINAL_HEAD_SHA.*TESTED_SHA/);
    assert.match(workflow, /Unable to retrieve a valid current PR head SHA\. Failing closed/);
    assert.match(workflow, /PR head changed after validation\. Tested:/);
  });

  it("classifies all UI runtime source paths but excludes supporting config and workflow paths", () => {
    assert.match(workflow, /src\/components\/app\/\*\|src\/components\/ui\/\*\|src\/routes\/\*\|src\/lib\/\*\|src\/styles\.css/);
    assert.doesNotMatch(workflow, /package\.json|bun\.lock|vite\.config|tsconfig|\.github\/workflows/);
  });

  it("only requests owner review and never invokes a merge command", () => {
    assert.match(workflow, /Require owner manual approval \(never auto-merge\)/);
    assert.match(workflow, /The repository owner must review the diff and checks/);
    assert.doesNotMatch(workflow, /^\s*gh\s+pr\s+merge\b/m);
    assert.doesNotMatch(permissionsBlock, /^\s*pull-requests:\s*write\s*$/m);
  });
});
