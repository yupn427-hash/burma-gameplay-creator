# Agent Team provider setup

The AI Agent Team workflow selects one provider for the entire run. It does not yet route individual agents to different providers.

## Existing providers

- Gemini: `GEMINI_API_KEY` repository secret.
- Groq: `GROQ_API_KEY` repository secret; the workflow pins the documented Free Tier model.

## Cloudflare Workers AI

To enable the optional Cloudflare provider, configure these repository settings:

- Secret `CLOUDFLARE_API_TOKEN`: a Cloudflare API token scoped to the account with Workers AI read/inference access. Do not put the token in repository variables or workflow inputs.
- Variable `CLOUDFLARE_ACCOUNT_ID`: the 32-character hexadecimal Cloudflare account ID. This is an identifier, not a secret.

The provider pins `@cf/zai-org/glm-4.7-flash`, which Cloudflare lists as available on Workers Free. It uses the OpenAI-compatible Workers AI Chat Completions endpoint. The workflow passes the Cloudflare token only to the Cloudflare generation step; Gemini and Groq steps do not receive it.

Workers AI Free includes 10,000 Neurons per day, resetting at 00:00 UTC. Neurons are model-compute units, not tokens, and the compatible inference response may not expose per-request Neuron consumption. Check actual daily usage in the Cloudflare dashboard. Provider-native Free Tier quotas and rate limits remain authoritative; if the allocation or model capacity is exhausted, the request fails. This integration does not switch providers, retry on a paid service, or upgrade billing automatically.

No live Cloudflare API request is part of CI. Tests use mocked HTTP responses. Configure the repository secret and variable only after reviewing and merging the pull request.
