# Agent Team provider setup

The active `ai-agent-team.yml` workflow uses one centrally validated provider route per Agent role. Gemini and Groq remain the first two providers. Cloudflare Workers AI is an optional final fallback and is omitted from the route when its dedicated credentials are absent or invalid.

## Provider credentials

- Gemini: `GEMINI_API_KEY` repository secret.
- Groq: `GROQ_API_KEY` repository secret.
- Cloudflare Workers AI:
  - `CLOUDFLARE_AI_API_TOKEN` repository secret. Create a dedicated token with Workers AI Read permission only.
  - `CLOUDFLARE_ACCOUNT_ID` repository variable. It must be the 32-character hexadecimal account ID.
  - Do not reuse `CLOUDFLARE_API_TOKEN`, which is reserved for Worker deployment and may have broader permissions.
  - Never put credentials in variables, Issue bodies, workflow inputs, source files, logs or artifacts.

Cloudflare inference is enabled only when both the dedicated AI token and a valid account ID are present. Missing credentials cleanly omit Cloudflare from every Agent route. The selected model is pinned to `@cf/zai-org/glm-4.7-flash`; no paid model, Workers Paid plan, AI Gateway prepaid credit or Unified Billing path is configured.

## Provider order and failure behavior

- Planning, architecture, development, recovery, debugging and release: Gemini model rotation, then Groq, then Cloudflare.
- QA, Security and primary peer consultation: Groq first, then Gemini model rotation, then Cloudflare.
- Secondary peer consultation: Gemini first, then Groq, then Cloudflare.
- QA and Security retain their independent-provider preference; Cloudflare is never promoted ahead of either configured primary provider.
- HTTP 401/403, 429 quota/capacity, 5xx, malformed JSON and timeouts are recorded with a failure category. A Cloudflare daily quota exhaustion (internal code `3036`) or capacity response (code `3040`) is not retried against Cloudflare in a loop; the router moves on or fails closed.
- Provider failures never override the deterministic QA, Security, path-scope or release gates.

## Free-tier limits

Workers AI Free includes 10,000 Neurons per day, resetting at 00:00 UTC. Neurons measure model compute and are not equivalent to tokens. The model page lists per-model unit pricing, but this integration does not enable paid billing. If the daily free allocation is exhausted, Cloudflare returns a quota error and the Agent Team proceeds to its next configured provider.

CI uses mocked HTTP responses only; it does not make live Cloudflare API requests.
