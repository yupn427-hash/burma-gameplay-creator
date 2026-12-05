# AI Agent Team

This repository includes an AI coding workflow that can be started either from GitHub Actions or by creating a specially marked GitHub Issue (for example, from ChatGPT when the GitHub connection is available).

1. **Chief** plans a small change from the task description.
2. **Developer** proposes complete file updates on an isolated branch.
3. **Tester** runs the same build, type-check, lint, and test commands used by the project validation pipeline.
4. **Debugger** gets one repair attempt when validation fails, followed by a complete re-test.

The workflow creates a pull request on an isolated branch. It does not push application changes directly to `main`.


## Autonomous merge and deployment

After a successful **AI Agent Team** run, the separate **AI Agent Safe Auto-Merge** workflow checks the PR created by that exact run. It uses metadata from the exact originating workflow artifact and rejects a PR if its head commit has changed since testing.

The initial auto-merge policy is deliberately narrow:
- Only changes under `src/components/ui/` or to `src/styles.css` are eligible.
- The PR must come from this repository, target `main`, be non-draft and contain no more than five changed files.
- Added lines are screened for selected sensitive runtime capabilities.
- Both **Validate UI changes** and **Validate AI feature changes** must pass on the exact tested commit.
- GitHub merge rules are not bypassed. If GitHub refuses the merge, the PR remains open.
- Workflow, deployment, auth, server, database, secrets and other application-logic changes stay outside the current allowlist.

When an eligible PR is merged to `main`, the existing **Build and deploy to Cloudflare Workers** workflow remains the production deployment authority. This is a staged policy, not unrestricted autonomous production access.

## One-time setup

1. Create a Gemini API key in Google AI Studio using an account and plan whose current quota suits your usage.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `GEMINI_API_KEY` and paste the key into the GitHub secret field. Do not put it in source code, commits, issues, or chat.
4. Ensure Actions are enabled for this repository.

The workflow uses the existing project default model `gemini-3.5-flash-lite`. The model can be changed by editing the workflow environment or by adding a `GEMINI_MODEL` environment value in the workflow. Free API quotas and model availability are controlled by Google and can change; the workflow is not unlimited.

## Start from ChatGPT or another GitHub-connected client

Create a new issue in this repository with the requested task as its body and include this exact marker on its own line at the end:

```html
<!-- ai-agent-task -->
```

When an issue is opened or reopened, only an issue created by the repository owner (`OWNER`) can start the agents directly. Non-owner issues require a separate `labeled` event where an explicitly approved maintainer applies `ai-agent-approved`; a label already present when an issue is opened or reopened is not sufficient. The workflow removes the marker before sending the task to Gemini. When it finishes successfully, it posts the pull request link as a comment on the issue. The maintainer's GitHub login must be listed in the repository variable `AI_AGENT_APPROVERS` (comma-separated, case-insensitive). If the variable is empty or unset, non-owner issue-triggered runs are denied.

The GitHub-connected client must have permission to create issues in this repository. If creating an issue from ChatGPT is not available in the connected account, use GitHub's issue creation page as a fallback.

## Run it from GitHub Actions

1. Open **Actions → AI Agent Team**.
2. Tap **Run workflow**, enter a specific task, then start it.
3. Open the run to view the Chief plan and validation logs.
4. Eligible UI-only PRs may be merged automatically after exact-commit policy and CI checks. Other PRs remain open.

## Guardrails

- Agent output is limited to five source files per run.
- Only selected source-file extensions under `src/` are writable.
- Subtitle Studio, core server entry, root route, shared service layer, auth/session/Supabase/secrets paths, workflows, migrations, and generated files are blocked.
- The workflow uses GitHub's short-lived workflow token rather than a personal access token.
- No production secrets are exposed to the model.
- A failed first validation gets one Debugger attempt. If the repair still fails, the workflow fails and does not create a PR.
- The auto-merge workflow is separate and privileged; it does not check out or execute PR code. It only merges a narrow UI-only allowlist after exact tested SHA and all required PR checks pass.
- Agent validation runs without persisted checkout credentials. A write token is exposed only to the later branch-push/PR-creation steps, after generated code has finished running.

## Autonomous organization foundation

The long-term organization charter, staged capability roadmap and durable execution state are tracked in:
- `.github/agents/PROJECT.md` — mission, roles, lifecycle and completion rules.
- `.github/agents/ROADMAP.md` — staged implementation plan; unchecked items are not implemented yet.
- `.github/agents/state.json` — current organization checkpoint and free-tier-only policy.
- `.github/agents/tasks.json` — prioritized task queue.
- `.github/agents/task-queue.mjs` — queue state machine for claiming, retrying, completing and recovering tasks.

The task queue helper is a persistence primitive, not yet a fully autonomous scheduler. Scheduled dispatch, safe queue-to-agent execution, quota-aware resume and completion evidence integration remain roadmap work. Do not describe the team as fully autonomous until those stages are implemented and verified.

The queue helper is covered by Node's built-in test runner in `.github/agents/task-queue.test.mjs`. The read-only `Validate Agent Queue` workflow syntax-checks the helper and runs those state-machine tests for pull requests touching agent files. Queue execution itself remains disabled until the scheduler milestone is implemented.

### Scheduled/Manual Queue Dispatcher (Issue #78)

The scheduled or manual queue dispatcher claims **at most one ready task per run** from the prioritized task queue.

- **Durable Checkpoint**: Project issue #78 serves as the durable queue checkpoint for tracking task state and execution progress.
- **Separate Dispatch**: Agent Team work is dispatched separately via GitHub Actions when a ready task is claimed.
- **Verification**: Maintainers can verify the dispatcher run in GitHub Actions, confirm the resulting Agent Team run, review the generated PR, and ensure that all required PR checks pass successfully before merge.
