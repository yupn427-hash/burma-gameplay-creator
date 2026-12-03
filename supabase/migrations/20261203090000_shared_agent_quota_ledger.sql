-- Shared, atomic Gemini free-tier quota reservations for GitHub Actions.
-- Apply only after owner review. This file is not executed by CI or this PR.
create schema if not exists agent_private;

revoke all on schema agent_private from public, anon, authenticated;
grant usage on schema agent_private to service_role;

create table if not exists agent_private.agent_quota_reservations (
  reservation_id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  run_id text not null,
  call_id text not null,
  reserved_at timestamptz not null default clock_timestamp(),
  lease_expires_at timestamptz not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'completed', 'failed', 'expired')),
  estimated_input_tokens integer not null check (estimated_input_tokens > 0),
  reserved_output_tokens integer not null check (reserved_output_tokens > 0),
  actual_prompt_tokens integer,
  actual_output_tokens integer,
  actual_total_tokens bigint,
  failure_code text,
  completed_at timestamptz,
  constraint agent_quota_reservations_actual_tokens_check check (
    num_nonnulls(actual_prompt_tokens, actual_output_tokens, actual_total_tokens) in (0, 3)
    and (
      num_nonnulls(actual_prompt_tokens, actual_output_tokens, actual_total_tokens) = 0
      or (
        actual_prompt_tokens >= 0
        and actual_output_tokens >= 0
        and actual_total_tokens >= actual_prompt_tokens::bigint + actual_output_tokens::bigint
      )
    )
  ),
  constraint agent_quota_reservations_completion_state_check check (
    (status = 'completed' and actual_total_tokens is not null and completed_at is not null)
    or (status <> 'completed' and actual_total_tokens is null and completed_at is null)
  ),
  constraint agent_quota_reservations_failure_state_check check (
    (status = 'failed' and failure_code is not null)
    or (status <> 'failed' and failure_code is null)
  )
);

create index if not exists agent_quota_reservations_reserved_at_idx
  on agent_private.agent_quota_reservations (reserved_at desc);
create index if not exists agent_quota_reservations_lease_idx
  on agent_private.agent_quota_reservations (lease_expires_at)
  where status = 'reserved';

alter table agent_private.agent_quota_reservations enable row level security;
revoke all on agent_private.agent_quota_reservations from public, anon, authenticated, service_role;

comment on table agent_private.agent_quota_reservations is
  'Private service-role-only atomic reservations for Gemini free-tier requests.';

create or replace function public.reserve_agent_quota(
  p_idempotency_key text,
  p_run_id text,
  p_call_id text,
  p_estimated_input_tokens integer,
  p_reserved_output_tokens integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, agent_private
as $$
declare
  v_existing agent_quota_reservations%rowtype;
  v_reservation_id uuid;
  v_now timestamptz;
  v_provider_day_start timestamptz;
  v_rpd bigint;
  v_rpm bigint;
  v_tpm bigint;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  ) <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role required';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 200
     or p_run_id is null or length(p_run_id) < 1 or length(p_run_id) > 100
     or p_call_id is null or length(p_call_id) < 1 or length(p_call_id) > 160 then
    raise exception using errcode = '22023', message = 'invalid reservation identifiers';
  end if;
  if p_estimated_input_tokens is null or p_estimated_input_tokens < 1
     or p_reserved_output_tokens is null or p_reserved_output_tokens < 1
     or p_estimated_input_tokens::bigint + p_reserved_output_tokens::bigint > 200000 then
    raise exception using errcode = '22023', message = 'invalid token reservation';
  end if;

  -- Serialize every reservation so concurrent workflow runs cannot race the caps.
  perform pg_advisory_xact_lock(hashtextextended('gemini-free-tier-quota-v1', 0));
  -- Capture time after the lock so a long lock wait cannot use a stale rate window.
  v_now := clock_timestamp();
  v_provider_day_start := date_trunc('day', v_now at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';

  update agent_private.agent_quota_reservations
     set status = 'expired'
   where status = 'reserved' and lease_expires_at <= v_now;

  delete from agent_private.agent_quota_reservations
   where reserved_at < v_now - interval '8 days';

  select * into v_existing
    from agent_private.agent_quota_reservations
   where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.status = 'reserved'
       and v_existing.lease_expires_at > v_now
       and v_existing.run_id = p_run_id
       and v_existing.call_id = p_call_id
       and v_existing.estimated_input_tokens = p_estimated_input_tokens
       and v_existing.reserved_output_tokens = p_reserved_output_tokens then
      return jsonb_build_object('reservation_id', v_existing.reservation_id, 'status', v_existing.status,
        'max_rpd', 450, 'max_rpm', 12, 'max_tpm', 200000);
    end if;
    raise exception using errcode = '23505', message = 'idempotency key already used';
  end if;

  select count(*) into v_rpd
    from agent_private.agent_quota_reservations
   where reserved_at >= v_provider_day_start;
  if v_rpd >= 450 then
    raise exception using errcode = 'P0001', message = 'quota_exhausted:rpd';
  end if;

  select count(*) into v_rpm
    from agent_private.agent_quota_reservations
   where reserved_at > v_now - interval '60 seconds';
  if v_rpm >= 12 then
    raise exception using errcode = 'P0001', message = 'quota_exhausted:rpm';
  end if;

  select coalesce(sum(
    case when status = 'completed' then actual_total_tokens
         else estimated_input_tokens::bigint + reserved_output_tokens::bigint end
  ), 0) into v_tpm
    from agent_private.agent_quota_reservations
   where reserved_at > v_now - interval '60 seconds';
  if v_tpm + p_estimated_input_tokens::bigint + p_reserved_output_tokens::bigint > 200000 then
    raise exception using errcode = 'P0001', message = 'quota_exhausted:tpm';
  end if;

  insert into agent_private.agent_quota_reservations (
    idempotency_key, run_id, call_id, lease_expires_at,
    estimated_input_tokens, reserved_output_tokens
  ) values (
    p_idempotency_key, p_run_id, p_call_id, v_now + interval '30 minutes',
    p_estimated_input_tokens, p_reserved_output_tokens
  ) returning reservation_id into v_reservation_id;

  return jsonb_build_object('reservation_id', v_reservation_id, 'status', 'reserved',
    'max_rpd', 450, 'max_rpm', 12, 'max_tpm', 200000);
end;
$$;

create or replace function public.complete_agent_quota(
  p_reservation_id uuid,
  p_prompt_tokens integer,
  p_output_tokens integer,
  p_total_tokens bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, agent_private
as $$
declare
  v_row agent_quota_reservations%rowtype;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  ) <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role required';
  end if;
  if p_reservation_id is null or p_prompt_tokens is null or p_output_tokens is null
     or p_total_tokens is null or p_prompt_tokens < 0 or p_output_tokens < 0
     or p_total_tokens < p_prompt_tokens::bigint + p_output_tokens::bigint then
    raise exception using errcode = '22023', message = 'invalid actual token usage';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('gemini-free-tier-quota-v1', 0));
  select * into v_row from agent_private.agent_quota_reservations
   where reservation_id = p_reservation_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'reservation not found';
  end if;
  if v_row.status = 'completed'
     and v_row.actual_prompt_tokens = p_prompt_tokens
     and v_row.actual_output_tokens = p_output_tokens
     and v_row.actual_total_tokens = p_total_tokens then
    return jsonb_build_object('reservation_id', p_reservation_id, 'status', 'completed');
  end if;
  if v_row.status <> 'reserved' then
    raise exception using errcode = '55000', message = 'reservation is not active';
  end if;

  update agent_private.agent_quota_reservations
     set status = 'completed',
         actual_prompt_tokens = p_prompt_tokens,
         actual_output_tokens = p_output_tokens,
         actual_total_tokens = p_total_tokens,
         completed_at = clock_timestamp()
   where reservation_id = p_reservation_id;

  return jsonb_build_object('reservation_id', p_reservation_id, 'status', 'completed');
end;
$$;

create or replace function public.fail_agent_quota(
  p_reservation_id uuid,
  p_failure_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, agent_private
as $$
declare
  v_status text;
  v_code text;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  ) <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role required';
  end if;
  if p_reservation_id is null or p_failure_code is null
     or p_failure_code !~ '^[a-zA-Z0-9_:-]{1,64}$' then
    raise exception using errcode = '22023', message = 'invalid failure metadata';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('gemini-free-tier-quota-v1', 0));
  select status, failure_code into v_status, v_code
    from agent_private.agent_quota_reservations
   where reservation_id = p_reservation_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'reservation not found';
  end if;
  if v_status = 'failed' and v_code = p_failure_code then
    return jsonb_build_object('reservation_id', p_reservation_id, 'status', 'failed');
  end if;
  if v_status <> 'reserved' then
    raise exception using errcode = '55000', message = 'reservation is not active';
  end if;

  update agent_private.agent_quota_reservations
     set status = 'failed', failure_code = p_failure_code
   where reservation_id = p_reservation_id;

  return jsonb_build_object('reservation_id', p_reservation_id, 'status', 'failed');
end;
$$;

revoke all on function public.reserve_agent_quota(text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.complete_agent_quota(uuid, integer, integer, bigint) from public, anon, authenticated;
revoke all on function public.fail_agent_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_agent_quota(text, text, text, integer, integer) to service_role;
grant execute on function public.complete_agent_quota(uuid, integer, integer, bigint) to service_role;
grant execute on function public.fail_agent_quota(uuid, text) to service_role;
