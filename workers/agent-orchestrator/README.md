# Agent orchestrator (Phase 3)

A separate Cloudflare Worker that coordinates the autonomous agent team for
this repo. It is intentionally **not** part of the production app Worker, so
agent automation can never affect the live site.

## What it does now

**Natural-language intake:** Abigail does not write issue format. A free-text
(Burmese) issue labelled `agent:ready`, or `POST /task` with
`{"text": "...", "approve": true}` (admin token), is converted by Gemini
using the real repo file list into title/summary/Target Files/Acceptance;
the issue is rewritten in structured form with the original text preserved
and a Burmese "နားလည်ပါပြီ" comment. Then the normal plan/approve flow runs.


Phase 3: plan -> trusted `/agent approve` -> implement (max 6 files) -> Reviewer agent -> draft PR -> QA. On QA failure it self-heals (re-implements with failure context, max attempts) and records lessons in `agent_events` that future Planner/Implementer prompts read. Up to 2 issues per cron run, `agent:priority` first. `GET /status` shows mode, Gemini usage today, and task state counts. No auto-merge: Abigail reviews and merges.

## Original M1 behaviour

Every 10 minutes (cron), if enabled, the Worker:

1. Checks the kill switches and the daily Gemini cap.
2. Finds one open issue labelled `agent:ready` from a trusted author.
3. Validates the issue's **Target Files** against the phase 1 allowlist
   (`src/`, `docs/`, `e2e/`; max 4 files; CI, migrations, build/deploy
   config, and this Worker are always denied).
4. Asks Gemini (fast model) for an implementation plan.
5. Stores the task/run/event in Supabase (`agent_*` tables) and posts the
   plan as an issue comment.

M1 makes **no code changes**. This Worker has no branch, commit, or
pull-request code at all. Implementation (M2) is a separate, reviewed step
that opens draft PRs only; merging to `main` stays human-only.

## Safety switches

All of these must allow a run before anything happens:

- `AGENTS_ENABLED` dashboard var is `"true"` (deliberately not in
  `wrangler.jsonc`; `keep_vars` preserves the dashboard value across
  deploys, and absent means disabled)
- `agent_config.agents_enabled` in Supabase is `true` (boolean or the
  string `"true"`; seeded `false`, flipping it back is the instant kill
  switch)
- Effective mode: Worker `AGENT_MODE` **and** Supabase `agent_mode` must
  both be `"implement"` for code changes; a mismatch downgrades to
  `dry_run` (never the reverse). `GET /health` and `GET /status` report
  `mode`, `worker_mode`, `config_mode`, and `mode_mismatch`. After merging
  the mode-resolution fix, set `agent_mode` to `"implement"` in Supabase
  before enabling the team, or it will plan only.
- Approval gate: a trusted human must post `/agent approve` on its own
  line (or the `agent:approved` label). The Worker's own comments carry
  orchestrator markers and can never approve; the intake confirmation
  deliberately never contains the literal command (issue #670).
- Intake file validation: Gemini-chosen target files are checked against
  real contents — dead redirect-only routes, hallucinated paths, and
  files with no keyword overlap with the task are rejected and conversion
  retries once with feedback, then fails safe. A sibling test file is
  added for `src/lib/` behaviour changes.
- Today's Gemini usage is under the daily cap
  (`agent_config.gemini_daily_cap`, default 50)
- Concurrency is 1: at most one issue per cron run, with a task lock and
  idempotency checks so re-runs never double-post a plan

Issue text is treated as untrusted data in the Gemini prompt, and generated
plans pass a secret-pattern scan before posting.

## M0 checklist (human, before deploying)

1. Create the `agent:ready` label in GitHub.
2. Create a fine-grained GitHub token scoped to **only this repo** with
   Issues read/write, Contents read, Metadata read. (M2 will need Contents
   and Pull requests write; grant those then, not now.) Set an expiry.
3. Decide the Gemini key: a separate key isolates agent quota from the
   app's AI features. If reusing the existing app key, the daily cap above
   is what protects the shared quota — keep it low.
4. Apply `supabase/migrations/20261231143000_agent_orchestrator_state.sql`
   to Supabase (merging this PR does not apply it).
5. Set Worker secrets (never commit values). `SUPABASE_URL` is set as a
   secret-type binding too, so dashboard values survive deploys:

   ```sh
   cd workers/agent-orchestrator
   wrangler secret put SUPABASE_URL
   wrangler secret put GITHUB_TOKEN
   wrangler secret put GEMINI_API_KEY
   wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   wrangler secret put ADMIN_TRIGGER_TOKEN   # optional, for manual /run
   ```

6. Deploy with `AGENTS_ENABLED` still `"false"`, check `GET /health`, then
   flip both kill switches (`AGENTS_ENABLED` var and
   `agent_config.agents_enabled`) and label one small test issue
   `agent:ready`.

## Tests

Policy unit tests use Node's built-in runner (the app's Vitest suite only
includes `src/**`):

```sh
node --test workers/agent-orchestrator/src/policy.test.ts
```

Note: the app's CI type-check (`tsconfig.json`) does not cover `workers/`
yet. This folder carries its own `tsconfig.json`; wiring it into CI is a
small follow-up.

## Manual trigger (optional)

Set an `ADMIN_TRIGGER_TOKEN` secret (any long random string) in the
dashboard: Worker → Settings → Variables and Secrets → Add → Type: Secret.
Then a run can be triggered without waiting for the cron:

```sh
curl -X POST https://burma-agent-orchestrator.yupn427.workers.dev/run \
  -H "x-admin-token: <token>"
```

The response is the run summary JSON. The manual trigger respects both kill
switches and dry-run mode exactly like the cron; without the secret set,
`POST /run` returns 404.

## Heartbeat

Every scheduled run writes a `heartbeat` row to `agent_events` with its
outcome (`disabled`, `idle`, `planned_dry_run`, `skipped`, `failed`,
`quota_exhausted`, or `error`), so a tick that did nothing is still visible.
No heartbeat rows at all means the cron is not firing or Supabase is
unreachable from the Worker — check Worker → Logs in the dashboard.
