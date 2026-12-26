# Google Skills Adoption

## Decision
Adopt a small, repository-local set of role-specific engineering skills. Do not install the entire upstream repository and do not introduce Google Cloud/Vertex AI dependencies.

The current Agent Team runs in GitHub Actions, uses the existing Gemini/Groq provider kernel, and keeps release control with the repository owner. Upstream skills that require Agent Platform, Vertex AI, GCP IAM, Agent Gateway, Model Armor, or Cloud Deploy are not directly executable in this architecture.

## Upstream references reviewed
- Google Agent Skills repository: https://github.com/google/skills
- Agent Platform Eval Flywheel: https://github.com/google/skills/tree/main/skills/cloud/agent-platform-eval-flywheel
- Agent Platform Prompt Management: https://github.com/google/skills/tree/main/skills/cloud/agent-platform-prompt-management
- Gemini API: https://github.com/google/skills/tree/main/skills/cloud/gemini-api
- Multi-agent security: https://github.com/google/skills/tree/main/skills/cloud/google-cloud-solution-multi-agent-security
- Google CI/CD pipeline design: https://github.com/google/skills/tree/main/skills/cloud/google-cicd-pipeline-design

## Local adaptations
- `skills/agent-evaluation/SKILL.md`: deterministic evaluation and failure analysis; no remote evaluation service.
- `skills/prompt-governance/SKILL.md`: Git-versioned prompts and schema compatibility; no managed prompt service.
- `skills/gemini-api-reliability/SKILL.md`: guidance for the existing direct REST/provider adapter; no SDK or model migration.
- `skills/multi-agent-security/SKILL.md`: trust boundaries and least privilege for GitHub Actions.
- `skills/ci-governance/SKILL.md`: protects existing workflow/job/artifact contracts; not a Google Cloud pipeline.

These are original repository-specific adapters informed by upstream concepts, not copied upstream skill implementations. Upstream project licensing remains documented in the Google repository.

## Runtime integration
`agent-skill-context.mjs` loads only a fixed role-to-skill map from checked-in files. It performs no network access, package installation, shell execution, or external API calls. Skill context is bounded and read-only. The workflow appends role-specific guidance to existing system prompts without changing provider routing, JSON schemas, model IDs, job dependencies, artifacts, queue state, permissions, or deployment behavior.

## Validation
Run:
```bash
node --check .github/agents/agent-skill-context.mjs
node --test .github/agents/agent-skill-context.test.mjs
node --test .github/agents/*.test.mjs
```

The full repository CI workflow remains the final integration gate. Passing CI does not merge or deploy the PR.
