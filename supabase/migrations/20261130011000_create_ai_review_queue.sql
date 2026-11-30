create table if not exists public.ai_review_queue (
  id bigint generated always as identity primary key,
  task text not null check (char_length(task) between 1 and 80),
  review_payload text,
  status text not null default 'pending' check (status in ('pending', 'reviewed')),
  audit_result jsonb,
  created_at timestamptz not null default now(),
  audited_at timestamptz
);

create index if not exists ai_review_queue_pending_idx
  on public.ai_review_queue (id)
  where status = 'pending';

create index if not exists ai_review_queue_created_at_idx
  on public.ai_review_queue (created_at);

alter table public.ai_review_queue enable row level security;
revoke all on table public.ai_review_queue from anon, authenticated;
grant all on table public.ai_review_queue to service_role;
grant usage, select on sequence public.ai_review_queue_id_seq to service_role;
