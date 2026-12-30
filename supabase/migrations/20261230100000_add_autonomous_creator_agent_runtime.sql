create table if not exists public.creator_agent_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  enabled boolean not null default false,
  game text not null default 'Honor of Kings Global' check (char_length(game) between 1 and 100),
  topic text not null default '' check (char_length(topic) <= 240),
  audience text not null default 'မြန်မာ Gaming ပရိသတ်' check (char_length(audience) between 1 and 160),
  platform text not null default 'tiktok' check (platform in ('both', 'tiktok', 'facebook')),
  duration text not null default '60' check (duration in ('15', '30', '60', '90')),
  tone text not null default 'competitive' check (tone in ('funny', 'competitive', 'professional', 'friendly')),
  language text not null default 'my' check (language in ('my', 'en')),
  next_run_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.creator_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  idempotency_key text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
  input jsonb not null,
  result jsonb,
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists creator_agent_tasks_ready_idx
  on public.creator_agent_tasks (run_after, created_at)
  where status = 'queued';

create index if not exists creator_agent_tasks_user_history_idx
  on public.creator_agent_tasks (user_id, created_at desc);

create index if not exists creator_agent_tasks_active_user_idx
  on public.creator_agent_tasks (user_id)
  where status in ('queued', 'running');

-- Record each background model request as it is attempted. This gives the
-- scheduled runtime exact per-request quota accounting instead of estimating
-- usage from task attempts or counting completed tasks as pending reservations.
create table if not exists public.creator_agent_task_usage (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.creator_agent_tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  worker_id text not null check (char_length(worker_id) between 1 and 120),
  request_index integer not null check (request_index in (1, 2)),
  created_at timestamptz not null default now(),
  unique (task_id, worker_id, request_index)
);

create index if not exists creator_agent_task_usage_user_created_idx
  on public.creator_agent_task_usage (user_id, created_at desc);

alter table public.creator_agent_settings enable row level security;
alter table public.creator_agent_tasks enable row level security;
alter table public.creator_agent_task_usage enable row level security;

drop policy if exists "creator agent settings own select" on public.creator_agent_settings;
create policy "creator agent settings own select"
  on public.creator_agent_settings for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "creator agent settings own insert" on public.creator_agent_settings;
create policy "creator agent settings own insert"
  on public.creator_agent_settings for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "creator agent settings own update" on public.creator_agent_settings;
create policy "creator agent settings own update"
  on public.creator_agent_settings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "creator agent tasks own select" on public.creator_agent_tasks;
create policy "creator agent tasks own select"
  on public.creator_agent_tasks for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.creator_agent_settings from anon;
revoke all on public.creator_agent_tasks from anon, authenticated;
revoke all on public.creator_agent_task_usage from public, anon, authenticated;
grant select, insert, update on public.creator_agent_settings to authenticated;
grant select on public.creator_agent_tasks to authenticated;
grant all on public.creator_agent_settings to service_role;
grant all on public.creator_agent_tasks to service_role;
grant all on public.creator_agent_task_usage to service_role;

drop trigger if exists creator_agent_settings_updated on public.creator_agent_settings;
create trigger creator_agent_settings_updated
  before update on public.creator_agent_settings
  for each row execute function public.update_updated_at_column();

create or replace function public.schedule_due_creator_agent_tasks()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  setting_row public.creator_agent_settings%rowtype;
  scheduled_count integer := 0;
  daily_key text;
begin
  for setting_row in
    select *
    from public.creator_agent_settings as settings
    where settings.enabled = true
      and settings.next_run_at <= now()
      and not exists (
        select 1
        from public.creator_agent_tasks as active_task
        where active_task.user_id = settings.user_id
          and active_task.status in ('queued', 'running')
      )
    order by settings.next_run_at asc
    for update skip locked
    limit 10
  loop
    daily_key := 'daily:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
    insert into public.creator_agent_tasks (
      user_id, idempotency_key, status, input, run_after
    ) values (
      setting_row.user_id,
      daily_key,
      'queued',
      jsonb_build_object(
        'game', setting_row.game,
        'topic', setting_row.topic,
        'audience', setting_row.audience,
        'platform', setting_row.platform,
        'duration', setting_row.duration,
        'tone', setting_row.tone,
        'language', setting_row.language
      ),
      now()
    )
    on conflict (user_id, idempotency_key) do nothing;

    update public.creator_agent_settings
    set next_run_at = now() + interval '1 day',
        updated_at = now()
    where user_id = setting_row.user_id;

    scheduled_count := scheduled_count + 1;
  end loop;
  return scheduled_count;
end;
$$;

create or replace function public.claim_creator_agent_task(p_worker_id text)
returns setof public.creator_agent_tasks
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  task_id uuid;
begin
  update public.creator_agent_tasks
  set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
      locked_at = null,
      locked_by = null,
      error = case when attempts >= max_attempts then 'Worker lease expired after maximum attempts.' else error end,
      run_after = case when attempts >= max_attempts then run_after else now() end,
      updated_at = now()
  where status = 'running'
    and locked_at < now() - interval '15 minutes';

  select id into task_id
  from public.creator_agent_tasks
  where status = 'queued' and run_after <= now() and attempts < max_attempts
  order by run_after asc, created_at asc
  for update skip locked
  limit 1;

  if task_id is null then
    return;
  end if;

  return query
  update public.creator_agent_tasks
  set status = 'running',
      attempts = attempts + 1,
      locked_at = now(),
      locked_by = left(coalesce(nullif(p_worker_id, ''), 'creator-agent-worker'), 120),
      error = null,
      updated_at = now()
  where id = task_id
  returning *;
end;
$$;

revoke all on function public.schedule_due_creator_agent_tasks() from public, anon, authenticated;
revoke all on function public.claim_creator_agent_task(text) from public, anon, authenticated;
grant execute on function public.schedule_due_creator_agent_tasks() to service_role;
grant execute on function public.claim_creator_agent_task(text) to service_role;
