---
name: gemini-api-reliability
description: Use the existing Gemini API integration safely with structured output, bounded retries, and provider fallback.
version: 1.0.0
source: Google Gemini API skill concepts, adapted to the repository's direct REST integration.
---

# Gemini API Reliability Skill

## Applicability
Use when reviewing or changing Gemini request construction, structured JSON generation, model selection, quota handling, retries, or Gemini/Groq fallback. The repository currently uses its existing direct Gemini REST integration and provider kernel.

## Rules
1. Verify current model IDs, endpoint paths, request fields, and response fields against current official Gemini API documentation before changing them. Never infer a model name from examples or an old skill revision.
2. Preserve the existing provider abstraction. Do not introduce the Google Gen AI SDK, Vertex AI, Agent Platform, service accounts, or a new provider unless the owner explicitly requests that architecture.
3. Keep API keys in GitHub/Cloudflare secrets and environment injection only. Never log, serialize, artifact, or include credentials in prompts or diagnostics.
4. Request structured output where supported, then parse and validate the response against the role's exact schema. Reject extra keys when the contract requires an exact shape.
5. Distinguish retryable transport, timeout, quota/rate-limit, server, safety/refusal, and invalid-request failures. Do not blindly retry non-retryable errors.
6. Use bounded retries with backoff and an overall deadline. Avoid retry multiplication across workflow, provider kernel, and caller layers.
7. Use the existing configured fallback provider only after classifying the primary failure. Preserve provider/model and failure-category diagnostics without raw prompts or responses.
8. Keep fallback output subject to the same schema, path, evidence, and security validators as primary output.
9. Treat provider quota exhaustion as an availability condition. Do not claim an agent completed work when no provider response was produced.
10. Do not silently change temperature, thinking settings, token limits, or model IDs as a reliability workaround.

## Verification
Test success, malformed JSON, schema-invalid JSON, timeout, 429/quota, 5xx, safety refusal, missing key, and fallback exhaustion with deterministic mocks. Live provider smoke tests are separate and must not be required for offline CI.
