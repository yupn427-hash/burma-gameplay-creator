create or replace function public.touch_ai_learning_memories(p_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.ai_learning_memories
  set usage_count = usage_count + 1,
      last_used_at = now()
  where id = any(p_ids)
    and is_active = true;
$$;
revoke all on function public.touch_ai_learning_memories(uuid[]) from public, anon, authenticated;
grant execute on function public.touch_ai_learning_memories(uuid[]) to service_role;
