-- Per-user daily AI request quota. UTC day boundary keeps accounting consistent across regions.
CREATE TABLE public.ai_usage_daily (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE public.ai_usage_daily ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.ai_usage_daily TO authenticated;
CREATE POLICY "Users can read their own AI usage"
  ON public.ai_usage_daily FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.consume_ai_usage()
RETURNS TABLE (
  allowed boolean,
  used integer,
  remaining integer,
  daily_limit integer,
  reset_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_usage_date date := timezone('UTC', now())::date;
  v_used integer;
  v_limit constant integer := 20;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO public.ai_usage_daily AS daily_usage (user_id, usage_date, request_count, updated_at)
  VALUES (v_user_id, v_usage_date, 1, now())
  ON CONFLICT (user_id, usage_date)
  DO UPDATE SET
    request_count = daily_usage.request_count + 1,
    updated_at = now()
  WHERE daily_usage.request_count < v_limit
  RETURNING request_count INTO v_used;

  IF v_used IS NOT NULL THEN
    RETURN QUERY SELECT true, v_used, greatest(v_limit - v_used, 0), v_limit,
      ((v_usage_date + 1)::timestamp AT TIME ZONE 'UTC');
  ELSE
    SELECT request_count INTO v_used
    FROM public.ai_usage_daily
    WHERE user_id = v_user_id AND usage_date = v_usage_date;

    RETURN QUERY SELECT false, coalesce(v_used, v_limit), 0, v_limit,
      ((v_usage_date + 1)::timestamp AT TIME ZONE 'UTC');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_ai_usage()
RETURNS TABLE (
  used integer,
  remaining integer,
  daily_limit integer,
  reset_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    coalesce(daily_usage.request_count, 0)::integer,
    greatest(20 - coalesce(daily_usage.request_count, 0), 0)::integer,
    20,
    ((timezone('UTC', now())::date + 1)::timestamp AT TIME ZONE 'UTC')
  FROM (SELECT 1) AS singleton
  LEFT JOIN public.ai_usage_daily AS daily_usage
    ON daily_usage.user_id = auth.uid()
   AND daily_usage.usage_date = timezone('UTC', now())::date
  WHERE auth.uid() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_usage() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_ai_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_ai_usage() TO authenticated;
