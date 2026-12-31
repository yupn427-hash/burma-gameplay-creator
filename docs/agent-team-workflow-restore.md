# Agent Team workflow restore (owner action required)

The Agent Team app UI/API and `.github/agents/*` runtime were restored from
commit `908538f^`. The GitHub App used by achi cannot create or update
`.github/workflows/*` files (no `workflows` permission), so the automation
workflows could not be restored automatically.

To re-enable GitHub automation, the repository owner must re-add these files
from commit `908538f^` (GitHub web UI or a local clone with workflow scope):

- `.github/workflows/ai-agent-team.yml` (main pipeline: schedule, issues, manual)
- `.github/workflows/agent-candidate-review.yml`
- `.github/workflows/agent-maintenance.yml`
- `.github/workflows/agent-team-resume-drill.yml`
- Benchmark/smoke workflows (optional): `gemini-broker-e2e.yml`,
  `gemini-broker-failure-path-e2e.yml`, `gemini-broker-test.yml`,
  `gemini-free-tier-smoke-test.yml`, `gemini-groq-coding-benchmark.yml`,
  `mock-gemini-quota-integration.yml`, `non-gemini-model-benchmark.yml`,
  `isolated-deploy-readiness-validation.yml`

Until then: Local Agent Plan (PM/Architect/QA/Security) works in the app with
no token; GitHub task sync needs `GITHUB_AGENT_TOKEN` set as a Cloudflare
secret and an admin account; tasks created as GitHub issues will wait until
the workflow is restored.

The shared Gemini quota ledger table was dropped by migration
`20261227000000_remove_agent_quota_ledger.sql` and was NOT restored; no
production migration was applied for this restore.
