# AI Agent Team

This repository includes an AI coding workflow that can be started from GitHub Actions or by creating a specially marked GitHub Issue (for example, from ChatGPT when the GitHub connection is available).

1. **Chief** plans a small change from the task description.
2. **Developer** proposes complete file updates on an isolated branch.
3. **Tester** runs the build, type-check, lint, and test commands.
4. **Debugger** gets one repair attempt when validation fails, followed by a complete re-test.

## Autonomous merge and deployment

After a successful **AI Agent Team** run, the separate **AI Agent Safe Auto-Merge** workflow checks the pull request created by that exact run. It does not check out or execute pull-request code while holding a write token.

The initial auto-merge policy is deliberately narrow:
- Only changes under `src/components/ui/` or to `src/styles.css` are eligible.
- The PR must come from the same repository, target `main`, be non-draft, and contain no more than five changed files.
- Added lines are screened for selected sensitive runtime capabilities.
- The original agent run must complete successfully, including its build, type-check, lint, and test steps.
- GitHub's normal merge rules are not bypassed. If GitHub refuses the merge, the PR remains open.
- Changes outside this narrow UI-only policy stay in a PR for review. The system does not auto-merge workflow, deployment, auth, server, database, secrets, or other application logic changes.

When an eligible PR is merged to `main`, the existing **Build and deploy to Cloudflare Workers** workflow runs. It rebuilds, type-checks, lints, tests, and only then deploys to Cloudflare. A failed deployment validation prevents the deploy step.

This is a staged safety policy, not unrestricted autonomous production access. Expand the allowlist only after reviewing real agent PRs and the repository's protection settings.

## One-time setup

1. Create a Gemini API key in Google AI Studio using an account and plan whose current quota suits your usage.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `GEMINI_API_KEY` and paste the key into the GitHub secret field. Do not put it in source code, commits, issues, or chat.
4. Ensure Actions are enabled for this repository.

The workflow uses the existing project default model `gemini-3.5-flash-lite`. The model can be changed by setting `GEMINI_MODEL` in the workflow. Free API quotas and model availability are controlled by Google and can change; the workflow is not unlimited.

## Start from ChatGPT or another GitHub-connected client

Create a new issue in this repository with the requested task as its body and include this exact marker on its own line at the end:

```html
<!-- ai-agent-task -->
```

When the issue is opened, GitHub Actions recognizes the marker and starts the agent workflow. Ordinary issues without the marker do not start the agents. The workflow removes the marker before sending the task to Gemini. When it finishes successfully, it posts the pull request link as a comment on the issue.

The GitHub-connected client must have permission to create issues in this repository. If creating an issue from ChatGPT is not available in the connected account, use GitHub's issue creation page as a fallback.

## Run it from GitHub Actions

1. Open **Actions → AI Agent Team**.
2. Tap **Run workflow**, enter a specific task, then start it.
3. Open the run to view the Chief plan and validation logs.
4. Eligible UI-only PRs may be merged automatically after the policy checks. Other PRs remain open for review.

## Guardrails

- Agent output is limited to five source files per run.
- Only selected source-file extensions under `src/` are writable.
- Subtitle Studio, core server entry, root route, shared service layer, auth/session/Supabase/secrets paths, workflows, migrations, and generated files are blocked.
- The workflow uses GitHub's short-lived workflow token rather than a personal access token.
- No production secrets are exposed to the model.
- A failed first validation gets one Debugger attempt. If the repair still fails, the workflow fails and does not create a PR.
- The auto-merge workflow uses a separate, privileged `workflow_run` event and treats PR contents as untrusted data.
