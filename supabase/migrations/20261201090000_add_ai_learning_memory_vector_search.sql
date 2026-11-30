create extension if not exists vector with schema extensions;

alter table public.ai_learning_memories
  add column if not exists embedding extensions.vector(1024),
  add column if not exists embedding_model text,
  add column if not exists embedding_updated_at timestamptz;

create or replace function public.record_ai_learning_memory(
  p_task text,
  p_lesson text,
  p_confidence numeric,
  p_embedding extensions.vector(1024)
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.ai_learning_memories as existing
    (task, lesson, source, confidence, embedding, embedding_model, embedding_updated_at)
  values
    (left(p_task, 80), left(p_lesson, 1200), 'automated_peer_review',
     greatest(0, least(1, p_confidence)), p_embedding,
     case when p_embedding is null then null else '@cf/baai/bge-m3' end,
     case when p_embedding is null then null else now() end)
  on conflict (task, lesson_hash) do update
    set evidence_count = existing.evidence_count + 1,
        confidence = greatest(existing.confidence, excluded.confidence),
        last_evidence_at = now(),
        updated_at = now(),
        is_active = true,
        embedding = coalesce(excluded.embedding, existing.embedding),
        embedding_model = coalesce(excluded.embedding_model, existing.embedding_model),
        embedding_updated_at = coalesce(excluded.embedding_updated_at, existing.embedding_updated_at);
$$;

revoke all on function public.record_ai_learning_memory(text, text, numeric, extensions.vector) from public, anon, authenticated;
grant execute on function public.record_ai_learning_memory(text, text, numeric, extensions.vector) to service_role;

create or replace function public.search_ai_learning_memories(
  p_task text,
  p_embedding extensions.vector(1024),
  p_match_count integer default 8
)
returns table (
  id uuid,
  task text,
  lesson text,
  confidence numeric,
  evidence_count integer,
  tags text[],
  similarity double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.task, m.lesson, m.confidence, m.evidence_count, m.tags,
         (1 - (m.embedding OPERATOR(extensions.<=>) p_embedding))::double precision as similarity
  from public.ai_learning_memories m
  where m.is_active = true
    and m.embedding is not null
    and (left(p_task, 80) = '*' or m.task = left(p_task, 80) or m.task = '*')
    and (1 - (m.embedding OPERATOR(extensions.<=>) p_embedding)) >= 0.25
  order by m.embedding OPERATOR(extensions.<=>) p_embedding asc
  limit least(greatest(coalesce(p_match_count, 8), 1), 12);
$$;

revoke all on function public.search_ai_learning_memories(text, extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.search_ai_learning_memories(text, extensions.vector, integer) to service_role;
