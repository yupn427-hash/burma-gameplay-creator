---
name: agent-evaluation
description: Evaluate agent behavior using deterministic acceptance checks, regression cases, and evidence-based failure analysis.
version: 1.0.0
source: Google Agent Platform Eval Flywheel concepts, adapted for local GitHub Actions.
---

# Agent Evaluation Skill

## Applicability
Use this guidance when planning or reviewing agent behavior, prompts, model routing, structured outputs, or repair loops. This is a repository-local adaptation; it does not require Vertex AI, Agent Platform, paid evaluation services, or new credentials.

## Evaluation method
1. Translate each acceptance criterion into an observable behavior and a reproducible test.
2. Prefer deterministic checks first: JSON/schema validation, exact-path checks, policy tests, test exit codes, provenance checks, and fixture-based regression tests.
3. Reuse real, sanitized failure cases from prior runs as regression fixtures. Record the expected result and the failure class.
4. Separate correctness, completeness, safety, reliability, and cost/latency. Do not collapse them into one subjective score.
5. Compare the same evaluation cases before and after a prompt, model, or code change.
6. Preserve failing cases. Fix the implementation or prompt; never lower a threshold, delete a case, or weaken an assertion merely to obtain a pass.
7. Treat model-as-judge feedback as advisory. It cannot override executable tests, deterministic policy, Security, or QA.
8. Report sample size, pass/fail counts, skipped/unavailable cases, provider/model, and known limitations. Do not claim statistical confidence from a small fixture set.

## Failure analysis
Classify failures before proposing a fix:
- task understanding or missing requirements;
- insufficient or stale source context;
- unsupported API/schema assumptions;
- malformed or incomplete structured output;
- provider quota, timeout, transport, or safety refusal;
- invalid patch or exact-match failure;
- regression in tests, security, or workflow contracts.

Use one bounded hypothesis per repair attempt. A provider outage is not a code-quality failure; malformed output is not evidence that the task itself is invalid.

## Repository constraints
- Use existing offline tests and benchmark infrastructure before introducing new services.
- Do not send source code, issue content, logs, or evaluation data to a new external service.
- Do not generate synthetic production data or invoke paid/remote evaluation APIs without explicit owner approval.
- Preserve the immutable PM file allowlist and independent QA/Security gates.
