# Shared Gemini quota ledger — owner setup guide

## Status and safety

This change is prepared as a pull request only. It does not apply this migration to the hosted Supabase project, create a database branch, change Supabase settings, create GitHub secrets, call Gemini, merge, or deploy.

The ledger uses the existing Supabase Free project and does not create a new project or paid resource. Free-plan availability does not guarantee zero charges for every account or usage pattern; the owner should verify billing and plan limits independently.

## Accounting scope

This ledger accounts for Gemini calls made by the GitHub Agent Team runner only. It does not automatically include unrelated application/server requests that may use the same Google AI Studio project or API key. Therefore it is a shared cross-workflow guard for Agent Team jobs, not a guarantee of total project-wide quota usage unless every other caller is also routed through the same ledger.

Google's rate-limit documentation says quotas are applied per project (not per API key) and RPD resets at midnight Pacific Time. The daily window below follows `America/Los_Angeles` so daylight-saving changes are handled by the timezone database. Check current limits in AI Studio before activation: https://ai.google.dev/gemini-api/docs/rate-limits

## Conservative limits

The SQL reservation function enforces fixed limits with safety margin against the Free-tier quota values supplied by the owner:

- 450 requests per Pacific Time day (America/Los_Angeles, DST-aware; below the reported 500 RPD)
- 12 requests in any rolling 60-second window (below the reported 15 RPM)
- 200,000 reserved/observed tokens in any rolling 60-second window (below the reported 250,000 TPM)

Input is estimated conservatively at one token per UTF-8 byte. Output tokens are reserved at the requested Gemini generation limit. After a successful response, actual Gemini usageMetadata replaces the reservation, including any actual overage; later reservations are blocked if that observed usage crosses the TPM cap. Failed or interrupted calls retain the full reservation for the relevant rolling window; this intentionally favors safety over availability.

## Required owner actions — only after reviewing and approving the PR

1. Review `supabase/migrations/20261203090000_shared_agent_quota_ledger.sql`.
2. Apply the migration to the existing Supabase project using the owner's normal migration/release process. Do not apply it from CI.
3. Add repository Actions variable `SUPABASE_URL` with the existing project's HTTPS API URL.
4. Add repository Actions secret `SUPABASE_SERVICE_ROLE_KEY` with a backend-only legacy `service_role` JWT or new `sb_secret_...` key. Never put it in a variable, source file, issue, artifact, or log.
5. Confirm that the key belongs to the same Supabase project referenced by `SUPABASE_URL`. The client sends legacy JWT keys in both `apikey` and `Authorization: Bearer`; new `sb_secret_...` keys are sent only in `apikey` because they are not JWTs.
6. Run a manually approved, low-volume smoke test and verify that reservations and actual usage appear in `agent_private.agent_quota_reservations`. Do not run this against production until the migration and secret are deliberately approved.

The `AI_AGENT_APPROVERS` repository variable is separate and only gates issue-triggered agent runs.

## Fail-closed behavior

The agent runner now requires both Supabase settings before any Gemini call. A missing setting, unreachable ledger, rejected reservation, invalid response, or missing/inconsistent Gemini usage metadata stops the run. No local-only budget or paid provider fallback substitutes for the shared ledger.

The SQL functions are executable only by `service_role`. Reservation rows are in the non-exposed `agent_private` schema, have RLS enabled, and are not granted directly to API roles. RPC calls are serialized with a transaction-scoped advisory lock so concurrent workflow runs cannot race the RPD/RPM/TPM checks.

## Verification still required before activation

- Exact-head GitHub CI and Agent tests.
- The base-branch CI workflow includes a conditional disposable PostgreSQL 17 integration job for quota-ledger changes; require that job to appear and pass on this PR before considering the ledger validated. It applies the migration only inside an ephemeral CI database and tests idempotency, failure accounting, lease expiry, Pacific-day RPD, rolling RPM/TPM, service-role-only RPC access, and concurrent reservations.
- After owner setup, one deliberately authorized low-volume smoke test against the existing project.
- Do not enable automatic CI Debugger retries until all of the above pass and the owner approves activation.