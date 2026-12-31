# Agent Team provider setup

The active `ai-agent-team.yml` workflow uses one centrally validated provider route per Agent role. Gemini and Groq are the only supported inference providers for this workflow.

## Provider credentials

- Gemini: `GEMINI_API_KEY` repository secret.
- Groq: `GROQ_API_KEY` repository secret.
- Never put credentials in variables, Issue bodies, workflow inputs, source files, logs or artifacts.

The Agent Team does not use Cloudflare Workers AI as an inference provider or fallback. Cloudflare Worker deployment credentials and application AI integrations are separate systems and are not used by this workflow.

## Provider order and failure behavior

- Planning, architecture, development, recovery, debugging and release: Gemini model rotation, then Groq.
- QA, Security and primary peer consultation: Groq first, then Gemini model rotation.
- Secondary peer consultation: Gemini first, then Groq.
- HTTP 401/403, 429, 5xx, malformed JSON and timeouts are recorded with a failure category. The router moves to the next configured Gemini/Groq route or fails closed.
- Provider failures never override the deterministic QA, Security, path-scope or release gates.

## Free-tier limits

Gemini and Groq availability, quota and model access are controlled by their respective providers. If all configured models fail or credentials are unavailable, the affected Agent stage fails closed; no Cloudflare inference fallback is attempted.

CI uses mocked HTTP responses only; it does not make live provider API requests.
