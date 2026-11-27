CREATE OR REPLACE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text, channel_name text, avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own profile select" ON public.profiles FOR SELECT TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY "own profile insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = id);
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);
CREATE TRIGGER profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN INSERT INTO public.profiles (id, display_name) VALUES (NEW.id, NEW.raw_user_meta_data->>'display_name'); RETURN NEW; END; $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE TABLE public.gameplay_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'gameplay', video_path text, video_name text, game text,
  aspect_ratio text NOT NULL DEFAULT '16:9',
  status text NOT NULL DEFAULT 'pending', result jsonb, error text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX gameplay_analyses_user_idx ON public.gameplay_analyses(user_id, created_at DESC);

CREATE TABLE public.saved_highlights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  analysis_id uuid REFERENCES public.gameplay_analyses(id) ON DELETE SET NULL,
  video_path text, title text NOT NULL DEFAULT '', start_seconds numeric NOT NULL, end_seconds numeric NOT NULL,
  score int, source text NOT NULL DEFAULT 'manual', aspect_ratio text NOT NULL DEFAULT '16:9',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX saved_highlights_user_idx ON public.saved_highlights(user_id, created_at DESC);
CREATE INDEX saved_highlights_analysis_idx ON public.saved_highlights(analysis_id);

CREATE TABLE public.content_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game text, idea text NOT NULL, is_used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX content_ideas_user_idx ON public.content_ideas(user_id, created_at DESC);

DO $$ DECLARE t text; BEGIN
FOREACH t IN ARRAY ARRAY['gameplay_analyses','saved_highlights','content_ideas'] LOOP
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY "own select" ON public.%I FOR SELECT TO authenticated USING ((select auth.uid()) = user_id)', t);
  EXECUTE format('CREATE POLICY "own insert" ON public.%I FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id)', t);
  EXECUTE format('CREATE POLICY "own update" ON public.%I FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id)', t);
  EXECUTE format('CREATE POLICY "own delete" ON public.%I FOR DELETE TO authenticated USING ((select auth.uid()) = user_id)', t);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t || '_updated', t);
END LOOP; END $$;

CREATE POLICY "own videos select" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'gameplay-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "own videos insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'gameplay-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "own videos update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'gameplay-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "own videos delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'gameplay-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);