create table if not exists public.subtitle_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','uploading','processing','transcribing','translating','ready','rendering','completed','failed','cancelled')),
  stage text not null default 'upload'
    check (stage in ('upload','audio_extraction','transcription','translation','editing','rendering','export','complete')),
  original_filename text,
  source_object_key text,
  output_object_key text,
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes between 1 and 1073741824),
  duration_seconds numeric(8,2) check (duration_seconds is null or duration_seconds between 0 and 600),
  target_language text,
  progress smallint not null default 0 check (progress between 0 and 100),
  attempt_count smallint not null default 0 check (attempt_count between 0 and 5),
  retry_count smallint not null default 0 check (retry_count between 0 and 4),
  last_error text,
  result jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz
);

create index if not exists subtitle_jobs_user_created_idx
  on public.subtitle_jobs (user_id, created_at desc);
create index if not exists subtitle_jobs_status_created_idx
  on public.subtitle_jobs (status, created_at)
  where status in ('queued','uploading','processing','transcribing','translating','rendering');

alter table public.subtitle_jobs enable row level security;

drop policy if exists "Users can view their own subtitle jobs" on public.subtitle_jobs;
create policy "Users can view their own subtitle jobs"
  on public.subtitle_jobs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.subtitle_jobs from anon, authenticated;
grant select on table public.subtitle_jobs to authenticated;
grant all on table public.subtitle_jobs to service_role;
