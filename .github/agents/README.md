# AI Agent Team

This repository includes a manually triggered, four-role AI coding workflow:

1. **Chief** plans a small change from the task description.
2. **Developer** proposes complete file updates on an isolated branch.
3. **Tester** runs the same build, type-check, lint, and test commands used by the project validation pipeline.
4. **Debugger** gets one repair attempt when validation fails, followed by a complete re-test.

The workflow creates a pull request. It never pushes agent changes to `main` and never deploys to Cloudflare. Normal pull-request checks still apply.

## One-time setup

1. Create a Gemini API key in Google AI Studio using an account and plan whose current quota suits your usage.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `GEMINI_API_KEY` and paste the key into GitHub's secret field. Do not put it in source code, commits, issues, or chat.
4. Ensure Actions are enabled for this repository.

The workflow uses the existing project default model `gemini-3.5-flash-lite`. The model can be changed by editing the workflow environment or by adding a `GEMINI_MODEL` environment value in the workflow. Free API quotas and model availability are controlled by Google and can change; the workflow is not unlimited.

## Run it from a phone

1. Open this repository on GitHub.
2. Tap **Actions** → **AI Agent Team**.
3. Tap **Run workflow**, enter a specific task, then start it.
4. Open the run to view the Chief plan and validation logs.
5. If it succeeds, open the generated pull request and review its changed files and checks before merging.

## Guardrails

- Agent output is limited to five source files per run.
- Only selected source-file extensions under `src/` are writable.
- Subtitle Studio, core server entry, root route, shared service layer, auth/session/Supabase/secrets paths, workflows, migrations, and generated files are blocked.
- The workflow uses GitHub's short-lived workflow token rather than a personal access token.
- No production secrets are exposed to the model.
- A failed first validation gets one Debugger attempt. If the repair still fails, the workflow fails and does not create a PR.
- A successful validation still creates a PR; it does not auto-merge or deploy.
