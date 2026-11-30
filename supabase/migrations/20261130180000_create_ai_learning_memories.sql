create table if not exists public.ai_learning_memories (
  id uuid primary key default gen_random_uuid(),
  task text not null check (char_length(task) between 1 and 80),
  lesson text not null check (char_length(lesson) between 30 and 1200),
  lesson_hash text generated always as (md5(lower(trim(lesson)))) stored,
  source text not null default 'automated_peer_review',
  confidence numeric(3,2) not null default 0.60 check (confidence >= 0 and confidence <= 1),
  evidence_count integer not null default 1 check (evidence_count >= 1),
  tags text[] not null default '{}',
  is_active boolean not null default true,
  usage_count integer not null default 0 check (usage_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_evidence_at timestamptz not null default now(),
  last_used_at timestamptz
);

create unique index if not exists ai_learning_memories_task_lesson_uidx
  on public.ai_learning_memories (task, lesson_hash);

create index if not exists ai_learning_memories_task_active_idx
  on public.ai_learning_memories (task, confidence desc, evidence_count desc, last_evidence_at desc)
  where is_active = true;

alter table public.ai_learning_memories enable row level security;
revoke all on table public.ai_learning_memories from anon, authenticated;
grant all on table public.ai_learning_memories to service_role;

create or replace function public.record_ai_learning_memory(
  p_task text,
  p_lesson text,
  p_confidence numeric
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.ai_learning_memories (task, lesson, source, confidence)
  values (left(p_task, 80), left(p_lesson, 1200), 'automated_peer_review', greatest(0, least(1, p_confidence)))
  on conflict (task, lesson_hash) do update
    set evidence_count = public.ai_learning_memories.evidence_count + 1,
        confidence = greatest(public.ai_learning_memories.confidence, excluded.confidence),
        last_evidence_at = now(),
        updated_at = now(),
        is_active = true;
$$;

revoke all on function public.record_ai_learning_memory(text, text, numeric) from public, anon, authenticated;
grant execute on function public.record_ai_learning_memory(text, text, numeric) to service_role;
