# Multi-AI Brain configuration

The Cloudflare Worker supports Gemini, OpenAI Responses API, Anthropic Messages API, and Cloudflare Workers AI through server-side adapters. Provider credentials are read only from Cloudflare Worker Secrets. They are never placed in client bundles or source files.

## Cloudflare Worker Secrets

Add only the providers you want to enable:

- `GEMINI_API_KEY` — existing Gemini credential
- `OPENAI_API_KEY` — OpenAI API credential
- `ANTHROPIC_API_KEY` — Anthropic API credential
- Cloudflare Workers AI uses the `AI` Worker binding; it does not need an API key.

Do not commit credentials or paste them into application source code.

## Worker variables

Set model IDs that are available to the corresponding provider account:

- `AI_PROVIDER` — default provider: `gemini`, `openai`, `anthropic`, or `cloudflare`
- `AI_PROVIDER_FAST` — optional fast-task override
- `AI_PROVIDER_REASONING` — optional reasoning-task override
- `AI_PROVIDER_CREATIVE` — optional creative-task override
- `AI_FALLBACK_PROVIDERS` — optional comma-separated fallback order; default is `gemini,openai,anthropic,cloudflare`
- `GEMINI_MODEL`, `OPENAI_MODEL`, `ANTHROPIC_MODEL` — provider model IDs
- Cloudflare Workers AI currently defaults to `@cf/meta/llama-3.1-8b-instruct` and can be selected with `AI_PROVIDER=cloudflare` or placed in `AI_FALLBACK_PROVIDERS`.
- Optional route-specific model variables: `GEMINI_MODEL_FAST`, `GEMINI_MODEL_REASONING`, `GEMINI_MODEL_CREATIVE`, and the corresponding `OPENAI_MODEL_*` / `ANTHROPIC_MODEL_*` names.

Legacy `AI_MODEL`, `AI_MODEL_FAST`, `AI_MODEL_REASONING`, and `AI_MODEL_CREATIVE` remain supported as Gemini model settings.

## Routing and fallback

Task classification selects fast, reasoning, or creative. The selected provider is attempted first, followed by the configured fallback chain. Providers without a key or model ID are skipped. A successful provider response is returned in the same JSON contract used by the app. If all providers fail, the request returns an error rather than fabricated content.

OpenAI uses the Responses API structured JSON Schema format. Anthropic uses Messages API `output_config.format` JSON Schema. Cloudflare Workers AI uses the `AI` binding with JSON-object response mode; the Worker then validates the result against the original app schema. Gemini uses `generateContent` with `responseJsonSchema`. Anthropic receives a compatible schema with unsupported constraints removed. Before accepting any provider response, the Worker parses its JSON and validates it locally against the original app schema, including required fields, types, nested objects, array counts, and supported constraints. Invalid output triggers the next provider fallback.

## Cost and observability

Successful calls record provider, model, task, token counts, and latency in `ai_usage_events`. Each fallback attempt can incur a separate provider charge. Configure only providers you intend to pay for and set provider-side usage limits. The daily prompt optimizer remains Gemini-only in this iteration.

## Validation

Run `bunx vitest run src/lib/ai-router.test.ts` before deployment. Tests cover route choice, Cloudflare binding availability, provider availability, fallback ordering, and the backwards-compatible Gemini default.
