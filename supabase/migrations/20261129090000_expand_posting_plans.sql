-- Expand posting plans for the date-based content planner.
CREATE TABLE IF NOT EXISTS public.posting_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  planned_date date NOT NULL,
  planned_time time NOT NULL DEFAULT '19:00',
  content_title text,
  game_name text,
  status text NOT NULL DEFAULT 'planned',
  platform text NOT NULL DEFAULT 'both',
  details text NOT NULL DEFAULT '',
  reminder_minutes integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.posting_plans
  ADD COLUMN IF NOT EXISTS planned_time time NOT NULL DEFAULT '19:00',
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'both',
  ADD COLUMN IF NOT EXISTS details text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reminder_minutes integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS posting_plans_user_date_idx
  ON public.posting_plans(user_id, planned_date, planned_time);

ALTER TABLE public.posting_plans ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.posting_plans TO authenticated;
GRANT ALL ON public.posting_plans TO service_role;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'posting_plans' AND policyname = 'posting plans own select') THEN
    CREATE POLICY "posting plans own select" ON public.posting_plans FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'posting_plans' AND policyname = 'posting plans own insert') THEN
    CREATE POLICY "posting plans own insert" ON public.posting_plans FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'posting_plans' AND policyname = 'posting plans own update') THEN
    CREATE POLICY "posting plans own update" ON public.posting_plans FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'posting_plans' AND policyname = 'posting plans own delete') THEN
    CREATE POLICY "posting plans own delete" ON public.posting_plans FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
  END IF;
END $$;
