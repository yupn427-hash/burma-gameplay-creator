# AI Agent Team

This repository includes an AI coding workflow that can be started from GitHub Actions or by creating a specially marked GitHub Issue.

## Current execution flow

1. **Research** gathers bounded repository and official-source context.
2. **Goal Planner** creates a validated task plan when the task is not already a persisted queue task.
3. **Chief** creates the implementation plan and reviews advisory roadmap proposals.
4. **Product/UX** provides user-flow and accessibility requirements.
5. **QA Agent** writes an acceptance-test and regression-test plan. It does not execute tests.
6. **Developer** proposes complete file updates on an isolated workspace.
7. **Preflight Debugger** may make up to two bounded repairs for generated-patch preflight errors (currently whitespace/diff checks, JavaScript syntax and JSON parsing).
8. **Security Review** reviews the final proposed files.
9. A separate **Validate generated patch** job, with no Gemini secret or write token, runs the project build, type-check, lint, project tests and Agent maintenance tests.
10. **Publish** creates a pull request only after validation succeeds.

The CI validation job is the actual test executor. There is currently **no automatic Debugger handoff after that full CI validation job fails**. Such a failure stops the workflow and no PR is published. Do not describe the current workflow as a complete Tester → Debugger → re-test loop.

The workflow creates a pull request on an isolated branch. It does not push application changes directly to `main`.

**Issue-trigger security status:** current `main` still starts the Agent Team for any marked issue opened/reopened. PR #222 proposes an owner/approved-maintainer preflight (including a separate approval-label event); it is not merged yet. Until that guard is merged, do not treat the marker as an access-control boundary or invite untrusted users to open marked issues.

## Autonomous merge and deployment

The separate **AI Agent Safe Auto-Merge** workflow is intended to inspect a PR created by an exact successful **AI Agent Team** run. It uses metadata from that originating run and rejects a PR if its head commit has changed since testing.

The intended policy is deliberately narrow:
- Only changes under `src/components/ui/` or to `src/styles.css` are candidates for UI-only auto-merge.
- All `.github/agents/**` Agent Ops files are excluded from auto-merge and require owner review.
- The PR must come from this repository, target `main`, be non-draft and contain no more than five changed files.
- Added lines are screened for selected sensitive runtime capabilities.
- The exact originating Agent Team run's secret-isolated validation job must succeed; job and check-run results are paginated and every reported check for the exact PR head must finish without failure; neutral and path-filtered skipped checks are non-blocking. The PR head is rechecked immediately before merge, and GitHub's merge request is pinned to that same tested SHA.
- GitHub merge rules are not bypassed. If GitHub refuses the merge, the PR remains open.
- Workflow, deployment, auth, server, database, secrets and other application-logic changes stay outside the low-risk allowlist.

The source-run-aware, UI-only validation correction is under review in PR #217. Until it is merged and a controlled eligible-path test has succeeded, **do not treat autonomous auto-merge as verified or operational**. No production deploy is performed by the Agent Team workflow.

When an eligible PR is merged to `main`, the existing **Build and deploy to Cloudflare Workers** workflow remains the production deployment authority. A main-branch deploy guard is under review separately in PR #216.

## One-time setup

1. Create a Gemini API key in Google AI Studio using an account and plan whose current quota suits your usage.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `GEMINI_API_KEY` and paste the key into the GitHub secret field. Do not put it in source code, commits, issues, or chat.
4. Ensure Actions are enabled for this repository.

The workflow uses the existing project default model `gemini-3.5-flash-lite`. Free API quotas and model availability are controlled by Google and can change; the workflow is not unlimited. Quota exhaustion must stop or defer work; it must not trigger a paid fallback.

## Start from GitHub Issues

Create a new issue with the requested task as its body and include this exact marker on its own line at the end:

```html
<!-- ai-agent-task -->
```

When an issue is opened or reopened, only an issue created by the repository owner (`OWNER`) can start the agents directly. Non-owner issues require a separate `labeled` event where an explicitly approved maintainer applies `ai-agent-approved`; a label already present when an issue is opened or reopened is not sufficient. The workflow removes the marker before sending the task to Gemini. When it finishes successfully, it posts the pull request link as a comment on the issue. The maintainer's GitHub login must be listed in the repository variable `AI_AGENT_APPROVERS` (comma-separated, case-insensitive). If the variable is empty or unset, non-owner issue-triggered runs are denied.

## Run it from GitHub Actions

1. Open **Actions → AI Agent Team**.
2. Choose **Run workflow**, enter a specific task, then start it.
3. Open the run to view the Chief plan and validation logs.
4. PRs remain open unless the separately guarded auto-merge workflow verifies every applicable condition.

## Guardrails

- Agent output is limited to five source files per run.
- Only selected source-file extensions under `src/` are writable.
- Subtitle Studio, core server entry, root route, shared service layer, auth/session/Supabase/secrets paths, workflows, migrations, and generated files are blocked.
- The workflow uses GitHub's short-lived workflow token rather than a personal access token.
- No production secrets are exposed to the model.
- The full generated-patch validation job runs without Gemini secrets or a write token.
- Current Debugger repair is limited to generated-patch preflight errors. Full build/type-check/lint/test failures are not automatically repaired yet.
- The auto-merge workflow is separate and privileged; it does not check out or execute PR code. It only considers the UI-only allowlist after exact tested SHA, originating-run validation and any reported PR checks pass. All Agent Ops files remain owner-review-only.
- A write token is exposed only to the later branch-push/PR-creation steps, after generated code has finished running.

## Autonomous organization foundation

The long-term organization charter, staged capability roadmap and durable execution state are tracked in:
- `.github/agents/PROJECT.md` — mission, roles, lifecycle and completion rules.
- `.github/agents/ROADMAP.md` — staged implementation plan; unchecked items are not implemented yet.
- `.github/agents/state.json` — current organization checkpoint and free-tier-only policy.
- `.github/agents/tasks.json` — prioritized task queue.
- `.github/agents/task-queue.mjs` — queue state machine for claiming, retrying, completing and recovering tasks.

The task queue helper is a persistence primitive, not yet a fully autonomous scheduler. Scheduled dispatch, safe queue-to-agent execution, quota-aware resume and completion evidence integration remain roadmap work. Do not describe the team as fully autonomous until those stages are implemented and verified.

The queue helper is covered by Node's built-in test runner in `.github/agents/task-queue.test.mjs`. The read-only **Validate Agent Queue** workflow syntax-checks the helper and runs the complete agent test suite for pull requests touching agent files. Queue execution itself remains disabled until the scheduler milestone is implemented.
