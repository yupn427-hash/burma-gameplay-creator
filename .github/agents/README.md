# AI Agent Team

This repository includes an AI coding workflow that can be started from the signed-in homepage Agent Task Center (which creates a marked GitHub Issue), by creating a specially marked GitHub Issue directly, or manually from GitHub Actions. The Task Center setup and required server-side GitHub token are documented in [docs/agent-task-center-setup.md](../../docs/agent-task-center-setup.md).

1. **Chief / Coordinator** inspects the task and repository context, defines acceptance criteria, and routes only materially relevant specialists.
2. **Developer** proposes complete file updates on an isolated branch using the repository's current source, tests, package manifest and configuration as the implementation source of truth.
3. **Independent Reviewer** runs separate QA and Security review tracks in parallel. QA checks every acceptance criterion and evidence; Security checks trust boundaries, secrets, permissions and data handling. Both must approve.
4. **CI** runs the applicable build, type-check, lint, project tests, Agent maintenance tests and browser smoke checks. These automated checks are distinct from the review tracks.
5. **Debugger** is invoked only for bounded, evidenced validation repairs. It uses the same strict Developer output contract and cannot expand the approved file set.
6. The workflow publishes an isolated pull request. The project owner reviews and merges it; production deployment remains a separate, explicitly authorized action.

The workflow creates a pull request on an isolated branch. It does not push application changes directly to `main`.

## Pull-request validation and manual merge

After a successful **AI Agent Team** run, the separate **AI Agent Safe Auto-Merge** workflow validates the pull request associated with that exact run. Despite its historical name, this workflow **never merges pull requests**. It verifies the originating-run metadata, exact tested commit, same-repository/main-branch policy, changed-file scope, and required CI checks, then asks the repository owner to review and merge manually.

The current low-risk validation policy is deliberately narrow:

- The PR must come from this repository, target `main`, be non-draft, and contain no more than five changed files.
- Allowed paths are Markdown files under `docs/`, `src/components/ui/`, `src/styles.css`, and the specifically allowlisted Agent Ops files under `.github/agents/`.
- Added lines are screened for selected sensitive runtime capabilities.
- **CI** and **Browser E2E** must pass on the exact tested commit. Agent Ops changes also require **Validate Agent Queue**; UI changes also require **Validate UI changes**.
- Workflow, deployment, auth, server, database, secrets, and other application-logic changes remain outside the low-risk allowlist.
- GitHub merge rules are not bypassed. The owner must inspect the diff and checks, then manually approve and merge.

When the owner merges an approved PR to `main`, the existing **Build and deploy to Cloudflare Workers** workflow remains the production deployment authority. Validation or preview success alone does not mean that Production was deployed.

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

## Run the Agent Team from GitHub Actions

1. Open **Actions → AI Agent Team**.
2. Tap **Run workflow**, enter a specific task, then start it.
3. Open the run to view the Chief plan and validation logs.
4. Review the generated PR and its exact-commit checks. The repository owner must merge it manually.

## Guardrails

- Agent output is limited to five source files per run.
- Only selected source-file extensions under `src/` are writable.
- Subtitle Studio, core server entry, root route, shared service layer, auth/session/Supabase/secrets paths, workflows, migrations, and generated files are blocked.
- The workflow uses GitHub's short-lived workflow token rather than a personal access token.
- No production secrets are exposed to the model.
- A failed first validation gets one Debugger attempt. If the repair still fails, the workflow fails and does not create a PR.
- The validation workflow does not check out or execute PR code with privileged write permissions.
- A write token is exposed only to the later branch-push/PR-creation steps, after generated code has finished running.
- The separate policy workflow has no `contents: write` or `pull-requests: write` permission and cannot merge PRs.

## Optional manual queue tools

The durable task queue remains available as an optional tool for the project owner. It is not scheduled and does not start background work automatically. Start it only when you choose **Actions → Autonomous Agent Queue Dispatcher → Run workflow**.

The queue definitions and checkpoint logic are tracked in:
- `.github/agents/PROJECT.md` — project and Agent Team operating charter.
- `.github/agents/ROADMAP.md` — staged proposals; unchecked items are not implemented or fully verified.
- `.github/agents/state.json` — organization checkpoint and free-tier-only policy.
- `.github/agents/tasks.json` — prioritized task queue.
- `.github/agents/task-queue.mjs` — queue state machine for claiming, retrying, completing and recovering tasks.

Each manual dispatcher run restores the trusted checkpoint from project issue #78, publishes read-only discovery, reconciles previous task issues against PR merge evidence, recovers stale work, claims at most one ready task, dispatches the Agent Team and persists the updated checkpoint. A task PR that is still open remains `awaiting_validation`; a task is completed only after the dispatcher verifies that its PR was merged into `main`.

The dispatcher supports bounded retries. An `in_progress` task older than 90 minutes is treated as stale and moved to retry backoff; after four automatic attempts it is blocked for owner review. The owner can inspect the queue and start a manual run when needed. This is not a 24/7 worker and no cron schedule is enabled.

### Cancelled queue tasks

When an unmerged task PR is closed, reconciliation checks its GitHub issue-event history. If the repository owner is the recorded closing actor, the task becomes `cancelled` and is excluded from future manual claims. If another actor closed it, the existing bounded retry policy applies. If the closing actor or event history cannot be verified, the task becomes `blocked` for owner review; the dispatcher does not guess or retry. Cancelled tasks remain in the durable checkpoint for auditability.
