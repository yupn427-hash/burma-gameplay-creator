create table if not exists public.ai_maintenance_runs (
  id bigint generated always as identity primary key,
  status text not null check (status in ('running', 'completed', 'partial', 'failed')),
  scheduled_at timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_ms integer,
  critic_status text not null default 'not_started',
  critic_audited integer not null default 0 check (critic_audited >= 0),
  critic_batches integer not null default 0 check (critic_batches >= 0),
  optimizer_status text not null default 'not_started',
  optimizer_tasks text[] not null default '{}',
  optimizer_task_count integer not null default 0 check (optimizer_task_count >= 0)
);

create index if not exists ai_maintenance_runs_started_at_idx
  on public.ai_maintenance_runs (started_at desc);

alter table public.ai_maintenance_runs enable row level security;
revoke all on table public.ai_maintenance_runs from anon, authenticated;
grant all on table public.ai_maintenance_runs to service_role;
grant usage, select on sequence public.ai_maintenance_runs_id_seq to service_role;
