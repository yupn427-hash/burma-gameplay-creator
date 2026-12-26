---
name: ci-governance
description: Integrate agent guidance without breaking existing GitHub Actions contracts, application CI, E2E, or deployment boundaries.
version: 1.0.0
source: General engineering practices informed by Google CI/CD skill catalog; not a Google Cloud pipeline implementation.
---

# CI Governance Skill

## Rules
1. Map every changed source file to the workflow job and test that actually validates it.
2. Preserve the single active AI Agent Team workflow and its prepare → PM → Architect → DEV → Peer/Recovery → QA/Security → Release dependencies.
3. Do not create a parallel dispatcher, duplicate queue, second task claim path, or competing release workflow.
4. Do not change workflow triggers, concurrency groups, permissions, artifact names/retention, branch selection, queue finalization, deployment triggers, or Cloudflare release behavior unless explicitly in scope and separately reviewed.
5. Keep skill loading local, deterministic, bounded, offline, and read-only. CI must not download skills or execute arbitrary commands from skill Markdown.
6. Run syntax checks and focused unit tests for changed agent modules. Run the repository's existing full CI suite for the PR.
7. Ensure new agent files are within the existing file policy and are not accidentally filtered from tracked source context.
8. Keep provider-independent maintenance, QA, Security, and queue reconciliation available when model providers are unavailable.
9. Never mark a skipped job as passed. Report each required check's actual status.
10. A PR passing CI is a review candidate, not authorization to merge or deploy.

## Compatibility gate
A change is not ready if it breaks workflow YAML validation, changes a required job dependency, changes an artifact contract, weakens exact-run provenance, or creates an alternate route around the existing owner-controlled release boundary.
