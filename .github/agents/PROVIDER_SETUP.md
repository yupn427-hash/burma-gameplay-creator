# Agent Team provider setup

The AI Agent Team workflow supports a default provider plus an independent provider selection for each Agent: Research, Goal Planner, Chief, Product & UX, QA, Developer, Debugger, and Security Review. Each Agent defaults to **inherit**, which uses the workflow's default provider. Choose Gemini, Groq, or Cloudflare separately for any role that should override it.

## Provider credentials

- Gemini: `GEMINI_API_KEY` repository secret.
- Groq: `GROQ_API_KEY` repository secret; the workflow pins the documented Free Tier model.
- Cloudflare: `CLOUDFLARE_API_TOKEN` repository secret and `CLOUDFLARE_ACCOUNT_ID` repository variable. The token must have Workers AI read/inference access; never put it in variables or workflow inputs.

The generation step receives the configured provider credentials so sequential Agent calls can route independently. Credentials are never written to logs or artifacts. This is one isolated generation step.

## Shared provider usage

Agents assigned to the same provider use the same repository credential/account and therefore consume that provider account's native quota pool. This is provider-native sharing, not a separate project-side quota or reservation system. The workflow logs per-Agent usage events and a final `PROVIDER_USAGE_SUMMARY` grouped by provider and Agent, including request counts, successes/failures, prompt/output/total token figures, and estimated-record counts.

Usage figures are provider-reported when available. If a compatible endpoint omits usage metadata, the workflow marks its conservative byte-based estimate as estimated; it is not an exact token count or a Cloudflare Neuron measurement. Check Cloudflare daily usage in its dashboard.

No internal Agent Team quota caps or provider-side quota changes are introduced. Native provider Free Tier quotas and rate limits remain authoritative. No automatic provider switching, paid fallback, billing upgrade, or retry-policy change is introduced.

## Cloudflare Workers AI

The provider pins `@cf/zai-org/glm-4.7-flash` and uses the OpenAI-compatible Workers AI Chat Completions endpoint. Workers AI Free includes 10,000 Neurons per day, resetting at 00:00 UTC. Neurons are model-compute units, not tokens. CI uses mocked HTTP responses and does not make live Cloudflare API requests.
