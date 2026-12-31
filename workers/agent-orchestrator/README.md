# Agent orchestrator (M1 dry-run)

A separate Cloudflare Worker that coordinates the autonomous agent team for
this repo. It is intentionally **not** part of the production app Worker, so
agent automation can never affect the live site.

## What M1 does

Every 15 minutes (cron), if enabled, the Worker:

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

- `AGENTS_ENABLED` var is `"true"` (committed as `"false"`)
- `agent_config.agents_enabled` in Supabase is `true` (seeded `false`;
  flipping it back is the instant kill switch)
- `AGENT_MODE` is `"dry_run"`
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

Deploy trigger: Workers Builds connected 2026-12-31; this note triggers the first orchestrator deploy (kill switches remain off, dry-run).
