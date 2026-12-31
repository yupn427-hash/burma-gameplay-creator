# AI Agent Team

This repository uses an Owner-governed, general-purpose software engineering team. It can inspect repository health, plan bounded work, implement changes, run independent QA and Security checks, repair failures, and publish reviewable pull requests. AI providers are replaceable workers for reasoning and code generation; they are not the authority for policy, provenance, QA, Security, queue state or release eligibility.

## One active execution workflow

The only Agent Team execution workflow is `.github/workflows/ai-agent-team.yml`. Queue preparation, task execution and queue finalization run inside the same workflow. The removed standalone dispatcher and self-driving-orchestrator workflows are not part of the active architecture.

The workflow supports four owner-governed entry paths:

- **Issue opened:** the repository Owner opens an issue whose title starts with `app-issue-`.
- **Issue labeled:** the repository Owner adds `agent:run` or `agent-task` to an issue.
- **Direct manual run:** the Owner starts **Actions → AI Agent Team → Run workflow** and supplies an issue number.
- **Queue run:** the Owner starts the same workflow and leaves `issue_number` blank, or the schedule starts it every six hours at 00:00, 06:00, 12:00 and 18:00 UTC.

The queue path performs the following operations in order:

1. Restore the latest trusted queue checkpoint from project issue #78.
2. Collect provider-independent maintenance evidence and reconcile existing task, PR and workflow-run state.
3. If a supported model provider is configured, atomically claim at most one ready task. If no provider is configured or no task is ready, reconcile and checkpoint without consuming an implementation attempt.
4. Create or reuse the task issue, link it to the queue record, and add a run-bound attempt marker.
5. Pack and upload a bounded context artifact containing the queue snapshot and maintenance evidence.
6. Run the same PM → Architect → Developer → Peer/Recovery → QA/Security → Release pipeline used by direct issue execution.
7. Reconcile the result and persist a new durable checkpoint, even when downstream execution fails.

The PM job verifies that the context artifact, task claim, task issue, attempt marker and owner-authorized workflow run all refer to the exact same run. The artifact validator trusts only the active `AI Agent Team` workflow on `main`; legacy dispatcher/orchestrator workflow paths are rejected.

## Agent responsibilities

1. **PM / Chief** converts the task into a bounded plan and exact file allowlist.
2. **Architect** validates the plan, file scope, evidence, risk and architecture constraints.
3. **Developer** proposes complete file changes on an isolated issue branch. It stages only the exact paths validated against the PM allowlist.
4. **Peer / Recovery** provide independent review and bounded repair guidance when implementation fails.
5. **QA** evaluates actual test/build exit codes and evidence.
6. **Security** evaluates exact-diff provenance, file policy and deterministic secret/dangerous-pattern scans.
7. **Debugger** receives one bounded repair opportunity when the pipeline permits it.
8. **Release** publishes a non-draft pull request only after the required gates pass.

Specialist routing is deterministic and advisory. Specialist advice cannot expand the PM allowlist, bypass Architect approval, override QA/Security, or authorize a merge or deployment.

## Safety and release boundary

- The workflow creates isolated branches and pull requests; it does not push application changes directly to `main`.
- The repository Owner retains control of review, merge, production deployment, rollback, authentication, database policy, secrets, billing and destructive operations.
- There is no automatic merge or production deployment.
- DEV patch application and test execution do not receive model API keys or GitHub write credentials. The separate branch-push step receives the short-lived GitHub workflow token only after exact changed-path validation.
- Agent Ops changes are constrained by the shared file policy. Workflow, deployment, auth, server, database, secrets and other protected paths remain outside the routine low-risk allowlist.
- High-risk or insufficiently evidenced work fails closed and requires owner review.
- A provider outage must not stop deterministic queue reconciliation, maintenance evidence collection, static policy checks or candidate verification. If no provider is configured, the queue does not claim a new implementation task.

## Durable queue and checkpoint

- `.github/agents/tasks.json` stores stable task IDs, priorities, dependencies, acceptance criteria, risk, attempt counts and checkpoints.
- `.github/agents/state.json` stores organization state, retry/resource policy and recovery metadata.
- `.github/agents/task-queue.mjs` implements atomic claiming, bounded retries, issue linking and safe release of an unstarted claim.
- `.github/agents/reconcile-agent-queue.mjs` reconciles task issues against workflow runs, PR state and merge evidence.
- `.github/agents/restore-queue-checkpoint.mjs` restores trusted checkpoints and serializes bounded SHA-256-verified snapshots.
- Project issue #78 stores the durable queue/state checkpoint. Checkpoint comments are accepted only from `github-actions[bot]`.
- Queue-created task issues carry `<!-- ai-agent-task -->` and a stable `<!-- queue-task-id: TASK_ID -->` marker. A separate attempt comment binds the task, attempt number and workflow run ID.
- A successful Agent Team run is not task completion. Completion requires the configured evidence, including verified PR merge into `main`. Open PRs remain awaiting validation.
- Retry attempts are bounded. A failed or interrupted run is reconciled on a later queue cycle; the queue state is not inferred from a model response.

## Operating the workflow

**Run one specific issue:** open **Actions → AI Agent Team → Run workflow**, enter the issue number, and run it.

**Process the next ready queue task:** open the same workflow, leave `issue_number` blank, and run it. The scheduled queue path uses the same entry point.

**Inspect progress:** review the AI Agent Team run summary, its task-context artifact, the linked task issue, pull request checks and the latest checkpoint comment on issue #78. Provider diagnostics are emitted as role, selected provider/model, attempt count and fallback failure categories; API keys, prompts and raw provider responses are not included in those diagnostics.

The scheduled queue implementation is covered by offline policy and handoff tests. Do not describe the system as fully autonomous until a live scheduled/manual run demonstrates checkpoint restoration, task claim, same-run artifact verification, execution, final reconciliation and subsequent resume.

## Core files

- `.github/agents/PROJECT.md` — operating charter and immutable boundaries.
- `.github/agents/ROADMAP.md` — staged capability roadmap and evidence requirements.
- `.github/agents/tasks.json` and `.github/agents/state.json` — durable queue seed and organization state.
- `.github/agents/agent-queue-dispatcher.mjs` — same-workflow queue preparation and finalization.
- `.github/agents/agent-queue-handoff.mjs` — task issue and attempt-marker validation.
- `.github/agents/agent-context-artifact.mjs` — bounded context packing and exact-run provenance validation.
- `.github/agents/agent-intelligence-kernel.mjs` — provider routing and normalized model responses.
- `.github/workflows/ai-agent-team.yml` — the single active Agent Team workflow.
- `.github/workflows/agent-maintenance.yml` — scheduled provider-independent maintenance evidence and queue health reporting.

Run the Agent Team policy suite with:

```bash
node --test .github/agents/*.test.mjs
```
