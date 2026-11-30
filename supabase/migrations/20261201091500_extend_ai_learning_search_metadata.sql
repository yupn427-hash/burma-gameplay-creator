drop function if exists public.search_ai_learning_memories(text, extensions.vector, integer);

create function public.search_ai_learning_memories(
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
  similarity double precision,
  is_active boolean,
  usage_count integer,
  created_at timestamptz,
  updated_at timestamptz,
  last_evidence_at timestamptz,
  last_used_at timestamptz,
  embedding_model text,
  embedding_updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.task, m.lesson, m.confidence, m.evidence_count, m.tags,
         (1 - (m.embedding OPERATOR(extensions.<=>) p_embedding))::double precision as similarity,
         m.is_active, m.usage_count, m.created_at, m.updated_at, m.last_evidence_at,
         m.last_used_at, m.embedding_model, m.embedding_updated_at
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
