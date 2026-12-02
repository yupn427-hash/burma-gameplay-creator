# Autonomous Organization Roadmap

This roadmap is deliberately staged. A capability is not considered implemented merely because it is described here.

## Stage 0 — Foundation and safe release
- [x] Existing issue/workflow task entry point.
- [x] Existing Chief → Developer → Tester → Debugger one-task workflow.
- [x] Narrow UI-only auto-merge experiment with exact-run artifact binding.
- [x] Require successful UI validation on the exact tested PR head before merge.
- [ ] Verify repository branch protection / rulesets and required check policy.
- [ ] Verify privileged workflow permissions and production deploy behavior in a real controlled run.

## Stage 1 — Durable project memory and queue
- [x] Store product goals, architecture decisions, milestones, tasks, dependencies and acceptance criteria in versioned repository files.
- [x] Define a machine-readable task schema with stable IDs, status, priority, dependencies, attempt count, checkpoint and retry-after.
- [x] Add atomic queue claiming and stale-lock recovery so concurrent runs cannot take the same task.
- [x] Record completion evidence (commit, PR, CI runs, deployment and acceptance results).
- [x] Add a progress summary that is understandable from GitHub Issues and repository docs.

## Stage 2 — Autonomous discovery and planning
- [x] Research agent evaluates repository health, user goals, repository dependencies and current API/model/free-tier changes using bounded official public sources (PR #157).
- [x] Supply bounded, evidence-backed local repository context to the Research Agent (PR #143); external API/model research remains outstanding.
- [x] Discover unchecked roadmap criteria and flag owner-review items in the scheduled read-only report (PR #145).
- [x] Generate stable, deduplicated roadmap task proposals with owner-review flags (PR #147); proposals remain advisory until Chief planning.
- [x] Have Chief review advisory roadmap proposals with owner-review and five-file scope gates (PR #149).
- [x] Persist validated Chief decisions to the originating task issue using the same durable queue snapshot (PR #152).
- [x] Add a deterministic read-only discovery snapshot for queue health (PR #137) and publish its advisory report from the scheduled runner (PR #140).
- [x] Import validated Chief-approved routine roadmap proposals into the durable queue with idempotency, dependency and owner-review gates (PR #153).
- [ ] Chief creates prioritized tasks from failures and maintenance signals; these signals are not yet converted into proposals.
- [x] Planner estimates per-task file scope and rejects oversized plans unless work is split into dependency-ordered tasks of at most five files (PR #155).
- [ ] Require explicit acceptance criteria and definition-of-done checks for every outcome.

## Stage 3 — Resumable execution
- [ ] Scheduled runner selects the next ready task and resumes from persisted checkpoint.
- [ ] Bound work by maximum tasks, model calls, tokens, wall time and concurrency per run.
- [ ] On daily quota exhaustion, save state and retry on the next scheduled opportunity.
- [ ] On monthly quota exhaustion, persist a blocked-until/retry condition and wait for quota restoration; do not bypass quotas.
- [ ] Use exponential backoff for transient errors and avoid tight retry loops.
- [ ] Ensure reruns are idempotent and do not duplicate branches, PRs, comments or tasks.

## Stage 4 — Quality and security
- [ ] Add targeted unit/integration/e2e tests and regression coverage.
- [ ] Add dependency and secret scanning that does not expose secret values.
- [ ] Introduce risk classification based on changed paths, permissions and diff semantics.
- [ ] Require exact tested SHA, all required CI checks, same-repository PR and current policy evaluation before auto-merge.
- [ ] Keep auth, secrets, permissions, destructive data changes, billing and production access changes in the owner-review lane.

## Stage 5 — Autonomous release and maintenance
- [ ] Release agent deploys through the existing Cloudflare Workers pipeline only after gates pass.
- [ ] Verify deployed version/health and attach evidence to the task.
- [ ] Scheduled maintenance detects failed deploys, stale tasks, flaky tests and dependency risks.
- [ ] Automatic rollback only when a safe, tested rollback mechanism exists; otherwise stop and escalate.

## Stage 6 — Outcome-level product delivery
- [ ] Accept a natural-language product goal as a single request.
- [ ] Discover requirements and produce a product plan without requiring the owner to micromanage tasks.
- [ ] Build a full vertical slice, then expand to all acceptance criteria.
- [ ] Run functional, accessibility, security, performance and deployment verification.
- [ ] Report completion with a working URL and known limitations.

## Current constraints
- GitHub Actions schedules are periodic, not always-on compute.
- Gemini/API quotas and model availability are controlled by the provider and may change.
- Free-tier exhaustion can delay work; it must not erase the queue.
- No paid API, paid plan, paid hosting or paid infrastructure may be introduced without explicit owner consent.
- Cloudflare Workers remains the current deployment target; do not introduce Vercel.
