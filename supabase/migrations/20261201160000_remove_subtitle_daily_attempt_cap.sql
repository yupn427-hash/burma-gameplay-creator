alter table public.subtitle_jobs
  drop constraint if exists subtitle_jobs_attempt_count_check;

alter table public.subtitle_jobs
  add constraint subtitle_jobs_attempt_count_check
  check (attempt_count >= 0);
