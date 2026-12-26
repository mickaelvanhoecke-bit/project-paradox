-- Candidate only; after generic-engine.sql. Session timer is separate from the legacy timer.
BEGIN;
ALTER TABLE public.pp_generic_runtime ADD COLUMN timer_ends_at timestamptz, ADD COLUMN timer_remaining_seconds integer,
 ADD CONSTRAINT pp_generic_timer_valid CHECK((timer_ends_at IS NULL OR timer_remaining_seconds IS NULL) AND (timer_remaining_seconds IS NULL OR timer_remaining_seconds BETWEEN 0 AND 86400));
CREATE TABLE public.pp_generic_timer_actions(
 request_id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES public.pp_generic_runtime(session_id) ON DELETE CASCADE,
 actor uuid NOT NULL REFERENCES public.profiles(id),
 action text NOT NULL CHECK(action IN('start','pause','resume','clear')),
 expected_revision integer NOT NULL, duration_seconds integer, revision integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pp_generic_timer_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pp_generic_timer_actions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pp_generic_timer_actions TO authenticated;
CREATE POLICY pp_generic_timer_action_gm ON public.pp_generic_timer_actions FOR SELECT TO authenticated USING((SELECT public.is_gm()));
CREATE INDEX pp_generic_timer_action_session ON public.pp_generic_timer_actions(session_id,revision);
CREATE FUNCTION public.pp_generic_timer(p_session uuid,p_request uuid,p_expected integer,p_action text,p_duration integer DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.pp_generic_runtime%ROWTYPE; old public.pp_generic_timer_actions%ROWTYPE; ends timestamptz; remain integer; ts timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu actif'; END IF;
 IF p_session IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<1 OR p_action IS NULL OR p_action NOT IN('start','pause','resume','clear') OR (p_action='start' AND (p_duration IS NULL OR p_duration NOT BETWEEN 1 AND 86400)) OR (p_action<>'start' AND p_duration IS NOT NULL) THEN RAISE EXCEPTION 'Chronomètre invalide'; END IF;
 PERFORM 1 FROM public.sessions WHERE id=p_session AND status='draft' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session préparée introuvable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,5));
 SELECT * INTO old FROM public.pp_generic_timer_actions WHERE request_id=p_request;
 IF FOUND THEN
  IF old.actor<>auth.uid() OR old.session_id<>p_session OR old.action<>p_action OR old.expected_revision<>p_expected OR old.duration_seconds IS DISTINCT FROM p_duration THEN RAISE EXCEPTION 'Identifiant déjà utilisé'; END IF;
  RETURN jsonb_build_object('revision',old.revision,'replayed',true);
 END IF;
 SELECT * INTO r FROM public.pp_generic_runtime WHERE session_id=p_session;
 IF NOT FOUND OR r.status<>'running' OR r.revision<>p_expected THEN RAISE EXCEPTION 'Phase inactive ou révision obsolète'; END IF;
 ts:=clock_timestamp();
 IF p_action='start' THEN ends:=ts+make_interval(secs=>p_duration);remain:=NULL;
 ELSIF p_action='pause' THEN
  IF r.timer_ends_at IS NULL THEN RAISE EXCEPTION 'Chronomètre non démarré'; END IF;
  ends:=NULL;remain:=greatest(0,ceil(extract(epoch FROM r.timer_ends_at-ts)))::integer;
 ELSIF p_action='resume' THEN
  IF r.timer_remaining_seconds IS NULL OR r.timer_remaining_seconds<=0 THEN RAISE EXCEPTION 'Aucun temps restant'; END IF;
  ends:=ts+make_interval(secs=>r.timer_remaining_seconds);remain:=NULL;
 ELSE ends:=NULL;remain:=NULL;
 END IF;
 UPDATE public.pp_generic_runtime SET timer_ends_at=ends,timer_remaining_seconds=remain,revision=r.revision+1,updated_at=ts WHERE session_id=p_session;
 INSERT INTO public.pp_generic_timer_actions(request_id,session_id,actor,action,expected_revision,duration_seconds,revision) VALUES(p_request,p_session,auth.uid(),p_action,p_expected,p_duration,r.revision+1);
 RETURN jsonb_build_object('revision',r.revision+1,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.pp_generic_timer(uuid,uuid,integer,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_generic_timer(uuid,uuid,integer,text,integer) TO authenticated;
-- A new phase always starts with an unconfigured timer, never a stale countdown.
CREATE FUNCTION public.pp_generic_timer_reset() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN
 IF NEW.phase_index IS DISTINCT FROM OLD.phase_index OR NEW.status='finished' THEN NEW.timer_ends_at:=NULL;NEW.timer_remaining_seconds:=NULL; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER pp_generic_timer_reset BEFORE UPDATE OF phase_index,status ON public.pp_generic_runtime FOR EACH ROW EXECUTE FUNCTION public.pp_generic_timer_reset();
REVOKE ALL ON FUNCTION public.pp_generic_timer_reset() FROM PUBLIC,anon,authenticated;
COMMIT;
