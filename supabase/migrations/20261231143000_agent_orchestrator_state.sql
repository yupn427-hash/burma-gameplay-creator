-- Agent orchestrator state (M1, dry-run only).
--
-- Tables used by the separate `burma-agent-orchestrator` Cloudflare Worker
-- (see workers/agent-orchestrator/). The Worker connects with the Supabase
-- service-role key, which bypasses RLS. RLS is enabled with no policies and
-- anon/authenticated grants are revoked, so the app's public clients cannot
-- read or write agent state.
--
-- This migration only creates new tables. It does not touch existing app
-- data. Apply it manually before deploying the Worker; merging the PR that
-- adds this file does not apply it.

create table if not exists public.agent_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

comment on table public.agent_config is
  'Runtime switches for the agent orchestrator. agents_enabled=false is the kill switch.';

insert into public.agent_config (key, value) values
  ('agents_enabled', 'false'::jsonb),
  ('agent_mode', '"dry_run"'::jsonb),
  ('gemini_daily_cap', '50'::jsonb)
on conflict (key) do nothing;

create table if not exists public.agent_tasks (
  id uuid primary key default gen_random_uuid(),
  repo text not null,
  issue_number integer not null,
  issue_title text not null default '',
  state text not null default 'queued'
    check (state in (
      'queued', 'planning', 'planned_dry_run', 'implementing',
      'pr_open', 'done', 'failed', 'skipped'
    )),
  target_files text[] not null default '{}',
  plan jsonb,
  branch text,
  pr_number integer,
  attempts integer not null default 0,
  lock_expires_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repo, issue_number)
);

comment on table public.agent_tasks is
  'One row per GitHub issue the agent team has picked up. Unique per repo+issue so cron runs are idempotent.';

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.agent_tasks (id) on delete cascade,
  role text not null
    check (role in ('triage', 'planner', 'implementer', 'reviewer', 'qa')),
  status text not null check (status in ('started', 'succeeded', 'failed')),
  model text,
  gemini_requests integer not null default 0,
  input_tokens integer,
  output_tokens integer,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.agent_events (
  id bigint generated always as identity primary key,
  task_id uuid references public.agent_tasks (id) on delete cascade,
  event_type text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists agent_events_task_created_idx
  on public.agent_events (task_id, created_at desc);

create table if not exists public.agent_quota_daily (
  day date primary key,
  gemini_requests integer not null default 0,
  updated_at timestamptz not null default now()
);

comment on table public.agent_quota_daily is
  'Daily Gemini request counter for the agent team, checked against agent_config.gemini_daily_cap.';

alter table public.agent_config enable row level security;
alter table public.agent_tasks enable row level security;
alter table public.agent_runs enable row level security;
alter table public.agent_events enable row level security;
alter table public.agent_quota_daily enable row level security;

revoke all on public.agent_config from anon, authenticated;
revoke all on public.agent_tasks from anon, authenticated;
revoke all on public.agent_runs from anon, authenticated;
revoke all on public.agent_events from anon, authenticated;
revoke all on public.agent_quota_daily from anon, authenticated;
