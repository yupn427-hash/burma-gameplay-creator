-- Remove the Agent Team-only Gemini quota ledger.
-- Preserve the original migration in history and tear down its database objects safely.
drop function if exists public.reserve_agent_quota(text, text, text, integer, integer);
drop function if exists public.complete_agent_quota(uuid, integer, integer, bigint);
drop function if exists public.fail_agent_quota(uuid, text);
drop schema if exists agent_private cascade;
