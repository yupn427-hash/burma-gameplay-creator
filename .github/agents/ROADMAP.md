# Autonomous Organization Roadmap

This roadmap is deliberately staged. A capability is not considered implemented merely because it is described here.

## Stage 0 — Foundation and safe release
- [x] Existing issue/workflow task entry point.
- [x] Existing Chief → Developer → Tester → Debugger one-task workflow.
- [x] Narrow UI-only auto-merge experiment with exact-run artifact binding.
- [x] Require successful UI validation on the exact tested PR head before merge.
- [x] Verify repository branch protection / rulesets and required check policy.
- [x] Verify privileged workflow permissions and production deploy behavior in a real controlled run.

## Stage 1 — Durable project memory and queue
- [x] Store product goals, architecture decisions, milestones, tasks, dependencies and acceptance criteria in versioned repository files.
- [x] Define a machine-readable task schema with stable IDs, status, priority, dependencies, attempt count, checkpoint and retry-after.
- [x] Add atomic queue claiming and stale-lock recovery so concurrent runs cannot take the same task.
- [x] Record completion evidence (commit, PR, CI runs, deployment and acceptance results).
- [x] Add a progress summary that is understandable from GitHub Issues and repository docs.

## Stage 2 — Autonomous discovery and planning
- [x] Research agent evaluates repository health, user goals, API/model changes, dependencies and free-tier constraints.
- [x] Chief creates prioritized tasks from unmet acceptance criteria, failures and maintenance signals.
- [x] Planner estimates task size/risk and splits tasks that exceed one run.
- [x] Require explicit acceptance criteria and definition-of-done checks for every outcome.

## Stage 3 — Resumable execution
- [x] Scheduled runner selects the next ready task and resumes from persisted checkpoint.
- [x] Bound work by maximum tasks, model calls, tokens, wall time and concurrency per run.
- [x] On daily quota exhaustion, save state and retry on the next scheduled opportunity.
- [x] On monthly quota exhaustion, persist a blocked-until/retry condition and wait for quota restoration; do not bypass quotas.
- [x] Use exponential backoff for transient errors and avoid tight retry loops.
- [x] Ensure reruns are idempotent and do not duplicate branches, PRs, comments or tasks.

## Stage 4 — Quality and security
- [x] Add targeted unit/integration/e2e tests and regression coverage.
- [x] Add dependency and secret scanning that does not expose secret values.
- [x] Introduce risk classification based on changed paths, permissions and diff semantics.
- [x] Require exact tested SHA, all required CI checks, same-repository PR and current policy evaluation before auto-merge.
- [x] Keep auth, secrets, permissions, destructive data changes, billing and production access changes in the owner-review lane.

## Stage 5 — Autonomous release and maintenance
- [x] Release agent deploys through the existing Cloudflare Workers pipeline only after gates pass.
- [x] Verify deployed version/health and attach evidence to the task.
- [x] Scheduled maintenance detects failed deploys, stale tasks, flaky tests and dependency risks.
- [x] Automatic rollback only when a safe, tested rollback mechanism exists; otherwise stop and escalate.

## Stage 6 — Outcome-level product delivery
- [x] Accept a natural-language product goal as a single request.
- [x] Discover requirements and produce a product plan without requiring the owner to micromanage tasks.
- [x] Coordinate multi-agent execution across product, research, planning, development, QA, security, release, and maintenance.
