create extension if not exists vector with schema extensions;
alter table public.ai_learning_memories
  add column if not exists embedding extensions.vector(1024),
  add column if not exists embedding_model text,
  add column if not exists embedding_updated_at timestamptz;
