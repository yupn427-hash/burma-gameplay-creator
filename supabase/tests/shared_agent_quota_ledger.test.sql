\set ON_ERROR_STOP on
BEGIN;
SET LOCAL request.jwt.claim.role = 'service_role';

DO $$
DECLARE
  v_result jsonb;
  v_again jsonb;
  v_id uuid;
  v_total bigint;
  v_rejected boolean;
  v_now timestamptz;
  v_day_start timestamptz;
  v_seed_time timestamptz;
  i integer;
BEGIN
  -- RPC execute grants are service-role-only; the table itself is not directly accessible.
  IF has_function_privilege('anon', 'public.reserve_agent_quota(text,text,text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.reserve_agent_quota(text,text,text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.complete_agent_quota(uuid,integer,integer,bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.complete_agent_quota(uuid,integer,integer,bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fail_agent_quota(uuid,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fail_agent_quota(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'an API role has direct execute permission on a quota RPC';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.reserve_agent_quota(text,text,text,integer,integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.complete_agent_quota(uuid,integer,integer,bigint)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fail_agent_quota(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role is missing quota RPC execute permission';
  END IF;
  IF has_table_privilege('service_role', 'agent_private.agent_quota_reservations', 'SELECT')
     OR has_table_privilege('service_role', 'agent_private.agent_quota_reservations', 'INSERT')
     OR has_table_privilege('service_role', 'agent_private.agent_quota_reservations', 'UPDATE')
     OR has_table_privilege('service_role', 'agent_private.agent_quota_reservations', 'DELETE')
     OR has_table_privilege('anon', 'agent_private.agent_quota_reservations', 'SELECT')
     OR has_table_privilege('authenticated', 'agent_private.agent_quota_reservations', 'SELECT') THEN
    RAISE EXCEPTION 'an API role has direct access to the private quota table';
  END IF;

  -- Idempotent reservation and actual usage reconciliation, including extra total tokens.
  v_result := public.reserve_agent_quota('ci-idempotency-key-001', 'ci-run', 'call-idempotent', 100, 100);
  v_id := (v_result ->> 'reservation_id')::uuid;
  v_again := public.reserve_agent_quota('ci-idempotency-key-001', 'ci-run', 'call-idempotent', 100, 100);
  IF (v_again ->> 'reservation_id')::uuid <> v_id THEN
    RAISE EXCEPTION 'idempotent reservation returned a different ID';
  END IF;
  PERFORM public.complete_agent_quota(v_id, 100, 20, 130);
  PERFORM public.complete_agent_quota(v_id, 100, 20, 130);
  SELECT actual_total_tokens INTO v_total
    FROM agent_private.agent_quota_reservations WHERE reservation_id = v_id;
  IF v_total <> 130 THEN RAISE EXCEPTION 'actual total token usage was not stored'; END IF;

  -- Failure is idempotent and retains conservative reservation accounting.
  v_result := public.reserve_agent_quota('ci-failure-key-001', 'ci-run', 'call-failure', 100, 100);
  v_id := (v_result ->> 'reservation_id')::uuid;
  PERFORM public.fail_agent_quota(v_id, 'provider_429');
  PERFORM public.fail_agent_quota(v_id, 'provider_429');
  IF NOT EXISTS (
    SELECT 1 FROM agent_private.agent_quota_reservations
    WHERE reservation_id = v_id AND status = 'failed' AND failure_code = 'provider_429'
      AND actual_total_tokens IS NULL
  ) THEN RAISE EXCEPTION 'failure reservation state was not preserved'; END IF;

  -- An expired lease is recovered before the next reservation.
  TRUNCATE agent_private.agent_quota_reservations;
  v_result := public.reserve_agent_quota('ci-lease-key-001', 'ci-run', 'call-lease-old', 100, 100);
  v_id := (v_result ->> 'reservation_id')::uuid;
  UPDATE agent_private.agent_quota_reservations
     SET lease_expires_at = clock_timestamp() - interval '1 second'
   WHERE reservation_id = v_id;
  PERFORM public.reserve_agent_quota('ci-lease-key-002', 'ci-run', 'call-lease-new', 100, 100);
  IF NOT EXISTS (
    SELECT 1 FROM agent_private.agent_quota_reservations
    WHERE reservation_id = v_id AND status = 'expired'
  ) THEN RAISE EXCEPTION 'expired reservation was not recovered'; END IF;

  -- Rolling RPM cap: the 13th request must be rejected.
  TRUNCATE agent_private.agent_quota_reservations;
  FOR i IN 1..12 LOOP
    PERFORM public.reserve_agent_quota(
      'ci-rpm-key-' || lpad(i::text, 3, '0'), 'ci-rpm-run', 'ci-rpm-call-' || i, 100, 100
    );
  END LOOP;
  v_rejected := false;
  BEGIN
    PERFORM public.reserve_agent_quota('ci-rpm-key-013', 'ci-rpm-run', 'ci-rpm-call-13', 100, 100);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM = 'quota_exhausted:rpm' THEN v_rejected := true; ELSE RAISE; END IF;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION '13th request was not blocked by RPM cap'; END IF;

  -- Rolling TPM cap: exact-cap reservation succeeds; the next token is rejected.
  TRUNCATE agent_private.agent_quota_reservations;
  PERFORM public.reserve_agent_quota('ci-tpm-key-001', 'ci-tpm-run', 'ci-tpm-call-1', 199000, 1000);
  v_rejected := false;
  BEGIN
    PERFORM public.reserve_agent_quota('ci-tpm-key-002', 'ci-tpm-run', 'ci-tpm-call-2', 1, 1);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM = 'quota_exhausted:tpm' THEN v_rejected := true; ELSE RAISE; END IF;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'TPM cap did not block the next reservation'; END IF;

  -- RPD cap: wait until the two-minute seed window is inside the current Pacific day.
  -- This removes the old midnight skip while keeping seed rows outside the rolling RPM window.
  TRUNCATE agent_private.agent_quota_reservations;
  v_now := clock_timestamp();
  v_day_start := date_trunc('day', v_now AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles';
  IF v_now - interval '2 minutes' < v_day_start THEN
    PERFORM pg_sleep(
      EXTRACT(EPOCH FROM (v_day_start + interval '2 minutes 1 second' - v_now))::double precision
    );
  END IF;
  v_now := clock_timestamp();
  v_day_start := date_trunc('day', v_now AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles';
  v_seed_time := v_now - interval '2 minutes';
  IF v_seed_time < v_day_start THEN
    RAISE EXCEPTION 'RPD test setup could not create seed rows inside the current Pacific day';
  END IF;

  INSERT INTO agent_private.agent_quota_reservations (
    idempotency_key, run_id, call_id, reserved_at, lease_expires_at,
    estimated_input_tokens, reserved_output_tokens
  )
  SELECT 'ci-rpd-seed-' || seed.n, 'ci-rpd-run', 'ci-rpd-call-' || seed.n,
         v_seed_time, v_now + interval '30 minutes', 1, 1
    FROM generate_series(1, 450) AS seed(n);
  v_rejected := false;
  BEGIN
    PERFORM public.reserve_agent_quota('ci-rpd-key-451', 'ci-rpd-run', 'ci-rpd-call-451', 1, 1);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM = 'quota_exhausted:rpd' THEN v_rejected := true; ELSE RAISE; END IF;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION '451st request was not blocked by RPD cap'; END IF;

  -- Function-level role guard also rejects forged/non-service JWT claims.
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  v_rejected := false;
  BEGIN
    PERFORM public.reserve_agent_quota('ci-denied-key-001', 'ci-denied-run', 'ci-denied-call', 1, 1);
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'non-service role was able to reserve quota'; END IF;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
END;
$$;

ROLLBACK;
