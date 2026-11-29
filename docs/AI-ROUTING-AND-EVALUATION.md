# AI model routing and evaluation

## Runtime routing

The Worker keeps the existing Gemini integration and selects a configured model by task class:

| Worker variable | Used for |
| --- | --- |
| `AI_MODEL` | Base model and fallback |
| `AI_MODEL_FAST` | Lightweight/default tasks |
| `AI_MODEL_REASONING` | Hero encyclopedia, analysis, strategy, troubleshooting, and long inputs |
| `AI_MODEL_CREATIVE` | Scripts, captions, ideas, and creator-content tasks |

The three specialist variables are optional. If they are unset, the existing `AI_MODEL` remains in use. If a specialist model request fails, the router retries once with `AI_MODEL`. Configure only model IDs that are available to the existing Gemini API key and account. No additional provider key is required for this first routing stage.

Reasoning routes use a higher Gemini thinking budget; creative routes use a medium budget; fast routes use a low budget. This is a model-selection layer, not yet cross-provider routing. OpenAI/Anthropic adapters are intentionally not enabled until their credentials, structured-output compatibility, telemetry, and cost controls are configured.

## Evaluation

- `src/lib/ai-evaluation.ts` contains deterministic JSON, key, field, list-count, text-presence, forbidden-text, and Burmese/English script checks.
- `AI_GOLDEN_CASES` starts with game-identity and strict-count cases.
- `src/lib/ai-router.test.ts` tests routing and evaluator behavior without calling a paid model.
- Both production build workflows run this test file before building and deploying.

These tests verify the routing and grading code. They do **not** prove that a live model is better than another model. A credible product-quality comparison still needs a larger set of human-reviewed gameplay prompts and expected constraints, the same cases run against each configured model, repeated trials, and reporting of accuracy, Burmese quality, latency, and token cost. The current prompt-improver judge remains a model-based signal, not ground truth.

## Safe rollout

Leave specialist model variables unset until the chosen model IDs have been verified in the Google AI project. Then configure one route at a time. The base model remains the automatic fallback.
