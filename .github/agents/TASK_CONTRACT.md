# Agent Team Task Contract

The Agent Team can bypass PM and Architect model calls when an owner-created Issue contains one valid AGENT_TASK_CONTRACT block. The block must be exact, machine-readable JSON.

## Required contract shape

Place one HTML comment block in the Issue body. Replace every example value with the real Issue identity and tracked repository paths.

<!-- AGENT_TASK_CONTRACT
{
  "schema_version": 1,
  "issue_number": 521,
  "issue_title": "Exact title of the owner-created Issue",
  "goal": "A bounded description of the engineering outcome.",
  "files_to_change": [
    "src/routes/example.test.tsx"
  ],
  "review_files": [
    "src/routes/example.test.tsx",
    "src/routes/example.tsx"
  ],
  "acceptance_criteria": [
    "The expected behavior is covered by a regression test.",
    "The full project test suite passes."
  ],
  "risk": "low",
  "architecture_rationale": "The selected implementation and test files are the complete dependency boundary for this change."
}
-->

## Validation rules

- The Issue must be open and authored by the repository owner.
- issue_number and issue_title must exactly match the Issue.
- Exactly one contract block is permitted; malformed or duplicate blocks fail closed.
- files_to_change must contain 1-5 unique tracked paths.
- review_files must contain 1-12 unique tracked paths and include every changed path.
- Every path must pass .github/agents/agent-file-policy.mjs.
- Acceptance criteria must contain 1-20 concise, non-empty strings.
- risk must be low, medium, or high.
- architecture_rationale must contain 20-1000 characters.
- Low-risk code/config changes require a relevant test file in review_files; a no-test exception must be classified medium risk and is marked for owner review.
- High-risk tasks are blocked from deterministic Architect approval and require a manual architecture decision.

## Provider behavior

- No contract: PM may use the configured model-provider fallback chain.
- Valid contract: PM writes the plan deterministically and does not call Gemini or Groq.
- Invalid contract: PM fails closed; it does not silently fall back to a model.
- Valid low/medium-risk contract: Architect performs deterministic path, tracked-file, relative-import and test/source evidence checks without a model call.
- Medium-risk approval is explicitly marked for owner review.
- Specialist routing is deterministic and advisory; it cannot widen the file allowlist or override QA/Security.

## Safe repository scope

Allowed text roots: src/, docs/, scripts/, e2e/, public/, tests/, test/, assets/, tools/, and .github/agents/.

Protected boundaries include .github/workflows/, deployment/Cloudflare configuration, package manifests and lockfiles, environment files, secrets, authentication, Supabase/database/migrations, generated route trees, and binary assets. Changes to protected boundaries require a separate owner-reviewed workflow.

The candidate QA/Security workflow remains independent of PM/Architect providers, validates the exact candidate SHA and PM allowlist, and never merges or deploys.
