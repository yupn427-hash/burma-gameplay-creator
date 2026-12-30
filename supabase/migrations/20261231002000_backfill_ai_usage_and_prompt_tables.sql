-- Backfill migration for schema drift found in the 2026-12-30 app audit.
--
-- These six tables exist in production and are used by the app, but no repo
-- migration created them, so a fresh database built from migrations would
-- not run the app. Definitions below match production exactly as inspected
-- on 2026-12-31 (columns, defaults, checks, keys, indexes, RLS, grants).
--
-- Every statement is idempotent: running this against production changes
-- nothing. RLS is enabled with no policies and only service_role has table
-- privileges, matching production (server-side access only).

create table if not exists public.ai_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid,
  user_email text,
  provider text not null default 'gemini',
  model text not null,
  task text not null,
  status text not null default 'success' check (status in ('success', 'error')),
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  total_tokens integer not null default 0 check (total_tokens >= 0),
  thinking_tokens integer not null default 0 check (thinking_tokens >= 0),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_events_created_at_idx
  on public.ai_usage_events (created_at desc);
create index if not exists ai_usage_events_user_created_idx
  on public.ai_usage_events (user_id, created_at desc);

create table if not exists public.ai_usage_admins (
  email text primary key,
  created_at timestamptz not null default now(),
  created_by text
);

create table if not exists public.ai_prompt_versions (
  id uuid primary key default gen_random_uuid(),
  task text not null,
  version integer not null,
  instructions text not null,
  quality_score numeric not null,
  evaluation jsonb not null default '{}'::jsonb,
  status text not null default 'candidate'
    check (status in ('candidate', 'active', 'superseded', 'rejected')),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (task, version)
);

create table if not exists public.ai_prompt_active (
  task text primary key,
  version_id uuid not null references public.ai_prompt_versions (id),
  updated_at timestamptz not null default now(),
  previous_version_id uuid references public.ai_prompt_versions (id),
  failure_count integer not null default 0
);

create index if not exists ai_prompt_active_version_id_idx
  on public.ai_prompt_active (version_id);
create index if not exists ai_prompt_active_previous_version_id_idx
  on public.ai_prompt_active (previous_version_id);

create table if not exists public.ai_prompt_feedback (
  id bigint generated always as identity primary key,
  task text not null,
  rating smallint not null check (rating >= 1 and rating <= 5),
  feedback text,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_prompt_improvement_runs (
  id bigint generated always as identity primary key,
  task text not null,
  status text not null
    check (status in ('started', 'activated', 'rejected', 'failed', 'skipped')),
  old_version integer,
  new_version integer,
  quality_score numeric,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.ai_usage_events enable row level security;
alter table public.ai_usage_admins enable row level security;
alter table public.ai_prompt_versions enable row level security;
alter table public.ai_prompt_active enable row level security;
alter table public.ai_prompt_feedback enable row level security;
alter table public.ai_prompt_improvement_runs enable row level security;

revoke all on table public.ai_usage_events from anon, authenticated;
revoke all on table public.ai_usage_admins from anon, authenticated;
revoke all on table public.ai_prompt_versions from anon, authenticated;
revoke all on table public.ai_prompt_active from anon, authenticated;
revoke all on table public.ai_prompt_feedback from anon, authenticated;
revoke all on table public.ai_prompt_improvement_runs from anon, authenticated;

grant all on table public.ai_usage_events to service_role;
grant all on table public.ai_usage_admins to service_role;
grant all on table public.ai_prompt_versions to service_role;
grant all on table public.ai_prompt_active to service_role;
grant all on table public.ai_prompt_feedback to service_role;
grant all on table public.ai_prompt_improvement_runs to service_role;
