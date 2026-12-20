# Agent Task Center setup

The homepage Task Center sends authenticated app-user requests to the existing AI Agent Team by creating a marked GitHub Issue. Progress reports are generated from the issue and its Agent Team comments; code and GitHub credentials are never displayed in the app.

## One-time Cloudflare secret

1. In GitHub, create a **fine-grained personal access token** limited to this repository only: `yupn427-hash/burma-gameplay-creator`.
2. Grant only these repository permissions:
   - **Issues: Read and write** (list task issues, create tasks, read comments).
   - **Pull requests: Read-only** (show the state of a PR produced by the agents).
   - Metadata is automatically read-only.
3. Do not grant Contents, Actions, Administration, Workflows, or other permissions. GitHub Actions uses its own scoped `GITHUB_TOKEN`; the Worker token does not dispatch workflows.
4. In the Cloudflare dashboard, open **Workers & Pages → Burma Creator AI Worker → Settings → Variables and Secrets**.
5. Add a secret named exactly `GITHUB_AGENT_TOKEN` and paste the token into the secret value field. Never put this token in source code, browser storage, a GitHub Issue, or a chat message.
6. Save the secret. The Worker reads it server-side only.

If the secret is missing, the Task Center will display a clear setup message and will not attempt to send tasks. Revoke the token in GitHub if it is exposed or no longer needed.

## How reports work

- The signed-in app user's Supabase identity is included in a private marker on each task issue. The API returns only issues with that user's marker.
- The `ai-agent-task` marker is handled by the consolidated `ai-agent-team.yml` workflow (`agent-queue-dispatcher.mjs`). It accepts Owner-opened `app-issue-*` or `[App Task] ` issues (carrying `<!-- ai-agent-task -->`) as well as `agent:run` / `agent-task` labeled issues.
- Task ID (`app-issue-{issue_number}`), Issue Number, Run ID, and attempt count are generated or read from GitHub automatically; users enter only task text.
- If `GITHUB_AGENT_TOKEN` is not configured or the user is working offline/in preview, the Task Center also provides a free Local Workspace Plan mode alongside the repository queue overview.
- Reports distinguish submitted tasks, failure/quota checkpoints, open pull requests, merged pull requests, and closed tasks based on GitHub records. Task ID, Run ID, and attempt count are shown when the dispatcher metadata comment is available.
- Each signed-in user can submit up to three tasks per hour. Task text is limited to 4,000 characters.
- The app asks users not to submit passwords, API keys, or private credentials.
- Reports refresh when the user opens the Task Center or taps Refresh. This avoids constant polling and unnecessary GitHub API usage.

GitHub Actions remain periodic and quota-bound. This Task Center does not provide continuous 24/7 execution.
