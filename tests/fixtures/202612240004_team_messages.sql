-- V4.1 draft: communication only. Apply to validation before approved production.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE TABLE public.team_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES public.profiles(id),
 author_role text NOT NULL CHECK(author_role IN('gm','candide','team')),
 author_name text NOT NULL CHECK(length(author_name) BETWEEN 1 AND 160),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pp_team_messages_team_created_idx ON public.team_messages(team_id,created_at DESC,id DESC);
CREATE INDEX pp_team_messages_author_idx ON public.team_messages(author_id);
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
-- Each team is a shared thread. GM and active Candides can read any team thread.
CREATE POLICY pp_messages_read ON public.team_messages FOR SELECT TO authenticated USING (
 (SELECT public.get_my_role()) IN ('gm','candide') OR
 ((SELECT public.get_my_role())='team' AND team_id=(SELECT public.pp_my_team_id()))
);
CREATE POLICY pp_messages_send ON public.team_messages FOR INSERT TO authenticated WITH CHECK (
 author_id=(SELECT auth.uid()) AND author_role=(SELECT public.get_my_role()) AND
 ((SELECT public.get_my_role()) IN ('gm','candide') OR
 ((SELECT public.get_my_role())='team' AND team_id=(SELECT public.pp_my_team_id())))
);
-- Only team_id and body are writable from the client. A trigger stamps the
-- identity using the authenticated profile, never metadata supplied by the caller.
CREATE FUNCTION public.pp_stamp_team_message() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_role text; v_name text;
BEGIN
 v_role:=public.get_my_role();
 IF auth.uid() IS NULL OR v_role IS NULL OR v_role NOT IN('gm','candide','team') THEN RAISE EXCEPTION 'Accès messagerie refusé'; END IF;
 IF v_role='team' AND NEW.team_id IS DISTINCT FROM public.pp_my_team_id() THEN RAISE EXCEPTION 'Équipe hors périmètre'; END IF;
 SELECT display_name INTO v_name FROM public.profiles WHERE id=auth.uid() AND active;
 IF v_name IS NULL THEN RAISE EXCEPTION 'Profil indisponible'; END IF;
 NEW.author_id:=auth.uid();
 NEW.author_role:=v_role;
 NEW.author_name:=left(btrim(v_name),160);
 NEW.created_at:=now();
 NEW.body:=btrim(NEW.body);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pp_stamp_team_message() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_stamp_team_message() TO authenticated;
CREATE TRIGGER pp_stamp_message BEFORE INSERT ON public.team_messages FOR EACH ROW EXECUTE FUNCTION public.pp_stamp_team_message();
REVOKE ALL ON public.team_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.team_messages TO authenticated;
GRANT INSERT(team_id,body) ON public.team_messages TO authenticated;
-- No authenticated UPDATE/DELETE/TRUNCATE: history is append-only.
DO $publication$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
 AND NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='team_messages') THEN
   ALTER PUBLICATION supabase_realtime ADD TABLE public.team_messages;
 END IF;
END $publication$;
COMMIT;
