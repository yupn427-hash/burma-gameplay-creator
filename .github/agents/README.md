# AI Agent Team

This repository includes an autonomous AI software organization runner, durable task queue, quota-aware retry policy, and exact SHA verification.

## Operating Rules
- Strict 5,000-character input boundary on task descriptions.
- Maximum 5 changed files per run under `src/**` and `.github/agents/**`.
- No direct pushes to `main`; pull request workflows and exact commit SHA provenance are strictly preserved.
- Free-tier rate limits and quotas are handled via backoff and scheduled rescheduling without paid fallback.

## Verification
Run automated checks locally using `npm test` before committing state checkpoints and queue progress.