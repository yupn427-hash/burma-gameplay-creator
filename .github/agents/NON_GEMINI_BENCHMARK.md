# Non-Gemini model benchmark

Use the **Non-Gemini Model Benchmark** GitHub Actions workflow to smoke-test alternative Free Tier models without calling Gemini or changing the production Agent Team routing.

## Models tested

- Groq: `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`.
- Cloudflare Workers AI: `@cf/zai-org/glm-4.7-flash`, `@cf/google/gemma-4-26b-a4b-it`, `@cf/qwen/qwen3.8-27b`.

`@cf/nvidia/nemotron-3-120b-a12b` was deliberately excluded because Cloudflare marked it deprecated with a November 20, 2026 shutdown date.

The model catalog and provider Free Tier availability can change. Check the providers' current model and rate-limit documentation before relying on a model in production.

## Required existing GitHub configuration

- Groq: `GROQ_API_KEY` repository secret.
- Cloudflare: `CLOUDFLARE_API_TOKEN` repository secret and `CLOUDFLARE_ACCOUNT_ID` repository variable.

The benchmark step receives only the selected providers' credentials. It never receives `GEMINI_API_KEY` and contains no Gemini endpoint or fallback path. Credentials are not written to logs or artifacts.

## Run

The benchmark runs automatically for same-repository pull requests that change the Agent model router, role-provider profile, benchmark implementation, or benchmark workflow. This checks alternative-provider availability before a routing change is accepted.

For an explicit manual run:

1. Open **Actions → Non-Gemini Model Benchmark → Run workflow**.
2. Choose `both` to test all six models, or select one provider.
3. Download the `non-gemini-model-benchmark-<run-id>` artifact.

Each model receives one fixed, small smoke-test request. The checks cover strict JSON output, a deterministic arithmetic result, normalized tag handling, and basic TypeScript implementation markers. The report includes HTTP status, latency, provider-reported usage when available, rate-limit headers, and check results.

This is a smoke benchmark, not a comprehensive coding benchmark. It makes no retries, no automatic provider switching, no paid fallback, and no changes to the production Agent Team provider assignments or quota/retry policies. Cloudflare Neurons are not interchangeable with tokens; if the provider does not report usage, the report says so rather than inventing a token estimate.


## Verified result — 2026-12-11

The PR #468 smoke run returned:
- Groq `openai/gpt-oss-120b`: passed all 5 checks (about 1.8 seconds).
- Groq `openai/gpt-oss-20b`: passed all 5 checks (about 1.3 seconds).
- Groq `qwen/qwen3.8-27b`: passed all 5 checks (about 0.8 seconds).
- All three tested Cloudflare Workers AI models returned HTTP 401 with the current repository token.

These are deterministic smoke-test results, not a comparative reasoning-quality ranking. The active Agent Team uses Gemini 3.8 Flash as the primary model, Groq Qwen 3.8 27B for coding/recovery fallback, and Groq GPT-OSS 120B for independent QA/Security review. Cloudflare is disabled until its AI inference credential is corrected.
