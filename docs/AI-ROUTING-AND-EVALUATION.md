# AI model routing and evaluation

## Runtime routing

The Worker now supports Gemini, OpenAI, and Anthropic through server-side provider adapters. It selects a provider and model by task class, then falls back through the configured provider order:

| Worker variable | Used for |
| --- | --- |
| `AI_PROVIDER` | Default provider |
| `AI_PROVIDER_FAST` | Optional fast-task provider override |
| `AI_PROVIDER_REASONING` | Optional reasoning-task provider override |
| `AI_PROVIDER_CREATIVE` | Optional creative-task provider override |
| `AI_FALLBACK_PROVIDERS` | Ordered comma-separated provider fallback list |
| `GEMINI_MODEL`, `OPENAI_MODEL`, `ANTHROPIC_MODEL` | Model IDs for each provider |
| Legacy `AI_MODEL*` variables | Backwards-compatible Gemini model configuration |

Provider credentials are optional Cloudflare Worker Secrets: `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY`. A provider is skipped if its key or model is missing. The selected provider is attempted first; the Worker then tries configured fallbacks. Gemini remains the default when no provider override is configured. See [MULTI-AI-BRAIN.md](./MULTI-AI-BRAIN.md) for the full setup and cost notes. The scheduled prompt optimizer still uses Gemini only.

## Evaluation

- `src/lib/ai-evaluation.ts` contains deterministic JSON, key, field, list-count, text-presence, forbidden-text, and Burmese/English script checks.
- `AI_GOLDEN_CASES` starts with game-identity and strict-count cases.
- `src/lib/ai-router.test.ts` tests routing and evaluator behavior without calling a paid model.
- Both production build workflows run this test file before building and deploying.

These tests verify the routing and grading code. They do **not** prove that a live model is better than another model. A credible product-quality comparison still needs a larger set of human-reviewed gameplay prompts and expected constraints, the same cases run against each configured model, repeated trials, and reporting of accuracy, Burmese quality, latency, and token cost. The current prompt-improver judge remains a model-based signal, not ground truth.

## Safe rollout

Leave specialist model variables unset until the chosen model IDs have been verified in the Google AI project. Then configure one route at a time. The base model remains the automatic fallback.
