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
- [x] Supply bounded, evidence-backed local repository context and bounded official external API/model research to the Research Agent (PR #143/#157).
- [x] Discover unchecked roadmap criteria and flag owner-review items in the scheduled read-only report (PR #145).
- [x] Generate stable, deduplicated roadmap task proposals with owner-review flags (PR #147); proposals remain advisory until Chief planning.
- [x] Have Chief review advisory roadmap proposals with owner-review and five-file scope gates (PR #149).
- [x] Persist validated Chief decisions to the originating task issue using the same durable queue snapshot (PR #152).
- [x] Add a deterministic read-only discovery snapshot for queue health (PR #137) and publish its advisory report from the scheduled runner (PR #140).
- [x] Import validated Chief-approved routine roadmap proposals into the durable queue with idempotency, dependency and owner-review gates (PR #153).
- [x] Chief creates prioritized tasks from failure and maintenance signals through bounded proposals; current-state revalidation, trusted Chief approval and idempotent queue import are enforced (PR #162/#164).
- [x] Planner estimates per-task file scope and rejects oversized plans unless work is split into dependency-ordered tasks of at most five files (PR #155).
- [x] Require explicit acceptance criteria and verifiable definition-of-done checks for goal-plan v2 and newly Chief-approved queue tasks (PR #155/#163/#164).

## Stage 3 — Resumable execution
- [x] Implement single-workflow scheduled queue dispatch, same-run task/context handoff and post-run checkpoint reconciliation.
- [ ] Verify a live scheduled/manual queue run end-to-end: checkpoint restore, atomic claim, exact-run artifact verification, task execution, final reconciliation and subsequent resume.
- [x] Bound work by maximum tasks, model calls, output tokens, wall time and concurrency per run: one task per dispatch, at most 7 model calls, 34,500 reserved output tokens and 18 minutes (PR #165).
- [x] On daily quota exhaustion, save state and retry on the next scheduled opportunity without consuming an implementation attempt (PR #95).
- [x] On monthly quota exhaustion, persist a blocked-until/retry condition and wait for provider quota restoration without paid fallback (PR #95).
- [x] Use bounded exponential backoff for transient errors and interrupted stale tasks; block after the automatic attempt limit (PR #95/#166), including recognized Gemini network transport failures (PR #175).
- [x] Ensure reruns are idempotent and do not duplicate branches, PRs, comments or tasks (queue import is idempotent; workflow publication fix PR #173 merged at f0c485f9 after exact-head CI, YAML, AI feature and UI/Cloudflare preview checks passed).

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

## Provider-independent engineering control plane
- [ ] Deterministic QA and Security run without model credentials and are not gated on successful AI code generation.
- [ ] Owner-supplied candidate branches can be checked against the exact original PM artifact and commit SHA after a generation failure.
- [ ] Provider adapters remain replaceable workers; provider outages do not stop queue reconciliation, repository audits, static policy checks, CI evidence collection or candidate verification.
- [ ] A provider-free maintenance lane can propose and complete only deterministic, policy-approved maintenance tasks; novel product code generation remains provider-assisted until a genuinely local or externally approved execution capability exists.
- [ ] Specialist routing covers architecture, frontend/mobile, backend/API, database, security, QA, DevOps, performance, accessibility, documentation and release engineering as task evidence requires.

## Current constraints
- GitHub Actions schedules are periodic, not always-on compute.
- Gemini/API quotas and model availability are controlled by the provider and may change; providers are not trusted policy authorities.
- Free-tier exhaustion can delay work; it must not erase the queue.
- No paid API, paid plan, paid hosting or paid infrastructure may be introduced without explicit owner consent.
- Cloudflare Workers remains the current deployment target; do not introduce Vercel.
