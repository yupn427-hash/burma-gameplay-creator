# Agent Intelligence Architecture

## Design

The active Agent Team uses four separate layers so model choices, collaboration structure, and role behavior can evolve without editing the immutable execution and security kernel.

### 1. Execution and safety kernel

`.github/agents/agent-intelligence-kernel.mjs`

- Routes every active role through one provider interface.
- Uses Gemini 3.8 Flash, Groq Qwen 3.8 27B, and Groq GPT-OSS 120B.
- Validates each role's response schema before accepting it.
- Falls back to the next configured provider when a request fails, JSON is malformed, or the role schema is invalid.
- Enforces provider diversity for independent QA, Security, and peer review.
- Validates the team structure and self-evolution file allowlist.

This file, workflow files, security policy tests, application code, credentials, and deployment settings are not self-evolution targets.

### 2. Model intelligence profiles

`.github/agents/agent-intelligence-profiles.json`

- PM, Developer, Recovery, Debugger, Release, and Evolution roles prefer Gemini, then Groq Qwen 3.8 27B, then GPT-OSS 120B.
- Architect prefers Gemini, then GPT-OSS 120B, then Qwen 3.8 27B.
- QA and Security prefer GPT-OSS 120B, then Gemini, then Qwen 3.8 27B.
- Primary peer consultation prefers Qwen 3.8 27B, then Gemini, then GPT-OSS 120B.
- Secondary peer consultation prefers Gemini, then GPT-OSS 120B, then Qwen 3.8 27B.
- QA and Security provider diversity is mandatory and cannot be weakened by a profile change.

### 3. Collaboration structure

`.github/agents/agent-team-structure.json`

- Selects one or two specialist peers for DEV failure.
- Connects QA failure to the Debugger Agent.
- Limits peer count to two and recovery attempts to one.
- Requires the independent Security Gate.
- Keeps auto-merge disabled.

The structure can change peer assignments only within the validated specialist-role allowlist. It cannot disable Security, enable auto-merge, or increase retry limits.

### 4. Specialist prompts

`.github/agents/prompts/`

- `peer-consultation.md`: independent diagnosis and recommended actions.
- `recovery.md`: minimal repair using the exact PM file allowlist.
- `qa.md`: evidence-only test failure extraction.
- `security.md`: independent fail-closed security review.

These prompt files are loaded by the active workflow, not dead documentation.

## Execution and collaboration

- An owner-created Issue whose title starts with `app-issue-` starts the Agent Team automatically when opened.
- The existing owner-applied `agent:run` and `agent-task` labels remain supported.
- Manual `workflow_dispatch` remains available for controlled reruns.

1. PM defines acceptance criteria and the exact file allowlist.
2. Architect validates the plan.
3. DEV implements only the approved files.
4. If DEV fails, the configured peer specialists analyze the failure in parallel.
5. Recovery independently verifies peer advice and attempts one bounded repair.
6. QA tests the result; Debugger assists when QA fails.
7. Security Gate independently reviews the final diff and remains mandatory.
8. Release creates or reuses the task PR only after required gates pass.

Peer output is advisory evidence, never authority to expand the PM allowlist or bypass Security.

## Self-evolution boundary

`validateSelfEvolutionProposal()` permits proposals to change only:
- `.github/agents/agent-intelligence-profiles.json`
- `.github/agents/agent-team-structure.json`
- Markdown files directly under `.github/agents/prompts/`

It rejects path traversal, executable prompt files, workflow/kernel/security changes, and proposals without at least a two-point reported score gain and test/Security/independent-review evidence.

**Current limitation:** this change adds the validated mutable configuration surface and proposal contract. It does not yet include the autonomous Evolution Agent that generates, benchmarks, reviews, and opens self-improvement PRs. That executor must be added separately; the current workflow does not self-modify on its own.

## Verified provider status

- Gemini 3.8 Flash is the primary model and must be verified in the post-merge Agent Team E2E run.
- Groq GPT-OSS 120B and Qwen 3.8 27B are used for different roles; both passed the repository's structured-output smoke checks.
- Groq GPT-OSS 20B also passed the smoke benchmark, but that test is not a comparative coding-quality leaderboard.
- Cloudflare Workers AI returned HTTP 401 with the current repository token and is disabled in active routing.

## Immutable operating limits

- No automatic merge.
- No production deployment from an app task.
- Security Gate cannot be skipped.
- Maximum two peer agents per failure.
- One bounded Recovery attempt.
- No self-evolution changes to workflows, kernel, security policy, app source, secrets, authentication, database, or deployment configuration.
