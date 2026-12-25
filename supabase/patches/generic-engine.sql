-- Candidate only. Apply after scenario-versions.sql in a disposable validation DB.
-- Legacy sessions remain untouched; generic runtime has its own lifecycle, independent of fixed legacy gauges.
BEGIN;
CREATE TABLE public.pp_generic_runtime (
 session_id uuid PRIMARY KEY REFERENCES public.pp_session_scenario_projection(session_id) ON DELETE CASCADE,
 phase_index integer NOT NULL CHECK(phase_index>0), status text NOT NULL CHECK(status IN('running','finished')),
 revision integer NOT NULL CHECK(revision>0), started_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.pp_generic_values (
 session_id uuid NOT NULL REFERENCES public.pp_generic_runtime(session_id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE, indicator_id text NOT NULL,
 value numeric NOT NULL CHECK(value BETWEEN -1000000000000000 AND 1000000000000000),
 threshold_state text NOT NULL CHECK(threshold_state IN('none','met','unmet')),
 PRIMARY KEY(session_id,team_id,indicator_id)
);
CREATE TABLE public.pp_generic_released_events (
 session_id uuid NOT NULL REFERENCES public.pp_generic_runtime(session_id) ON DELETE CASCADE,
 event_id text NOT NULL, phase_index integer NOT NULL CHECK(phase_index>0), title text NOT NULL, description text NOT NULL,
 released_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(session_id,event_id)
);
CREATE TABLE public.pp_generic_actions (
 request_id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES public.pp_generic_runtime(session_id) ON DELETE CASCADE,
 actor uuid NOT NULL REFERENCES public.profiles(id), action text NOT NULL CHECK(action IN('start','advance','finish','adjust')),
 payload jsonb NOT NULL, revision integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pp_generic_runtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pp_generic_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pp_generic_released_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pp_generic_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pp_generic_runtime,public.pp_generic_values,public.pp_generic_released_events,public.pp_generic_actions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pp_generic_runtime,public.pp_generic_values,public.pp_generic_released_events,public.pp_generic_actions TO authenticated;
CREATE POLICY pp_generic_runtime_read ON public.pp_generic_runtime FOR SELECT TO authenticated USING((SELECT public.is_gm()) OR (SELECT public.get_my_role())='candide' OR ((SELECT public.get_my_role())='team' AND session_id=(SELECT public.pp_my_session_id())));
CREATE POLICY pp_generic_value_read ON public.pp_generic_values FOR SELECT TO authenticated USING((SELECT public.is_gm()) OR (SELECT public.get_my_role())='candide' OR ((SELECT public.get_my_role())='team' AND session_id=(SELECT public.pp_my_session_id()) AND team_id=(SELECT public.pp_my_team_id())));
CREATE POLICY pp_generic_event_read ON public.pp_generic_released_events FOR SELECT TO authenticated USING((SELECT public.is_gm()) OR (SELECT public.get_my_role())='candide' OR ((SELECT public.get_my_role())='team' AND session_id=(SELECT public.pp_my_session_id())));
CREATE POLICY pp_generic_action_gm ON public.pp_generic_actions FOR SELECT TO authenticated USING((SELECT public.is_gm()));
CREATE INDEX pp_generic_value_team_idx ON public.pp_generic_values(team_id,session_id);
CREATE INDEX pp_generic_action_session_idx ON public.pp_generic_actions(session_id,revision);
-- Prevent direct mutation by any browser role. This one narrowly scoped SECURITY DEFINER RPC performs
-- transactional writes, explicitly verifies active GM, uses fixed SQL and an empty search_path, and never returns private config.
CREATE FUNCTION public.pp_generic_command(p_session uuid,p_request uuid,p_expected integer,p_action text,p_team uuid DEFAULT NULL,p_indicator text DEFAULT NULL,p_value numeric DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg jsonb; rt public.pp_generic_runtime%ROWTYPE; old public.pp_generic_actions%ROWTYPE; phase jsonb; indic jsonb; item jsonb; team_rec record; next_phase integer; next_rev integer; threshold text; payload jsonb; n integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu actif'; END IF;
 IF p_session IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_action IS NULL OR p_action NOT IN('start','advance','finish','adjust') THEN RAISE EXCEPTION 'Commande invalide'; END IF;
 IF p_action='adjust' THEN
  IF p_team IS NULL OR p_indicator IS NULL OR p_value IS NULL OR NOT (p_value BETWEEN -1000000000000000 AND 1000000000000000) THEN RAISE EXCEPTION 'Valeur de jauge invalide'; END IF;
 ELSIF p_team IS NOT NULL OR p_indicator IS NOT NULL OR p_value IS NOT NULL THEN RAISE EXCEPTION 'Paramètres inattendus'; END IF;
 payload:=jsonb_build_object('expected',p_expected,'team',p_team,'indicator',p_indicator,'value',p_value);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,2));
 SELECT * INTO old FROM public.pp_generic_actions WHERE request_id=p_request;
 IF FOUND THEN
  IF old.actor<>auth.uid() OR old.session_id<>p_session OR old.action<>p_action OR old.payload<>payload THEN RAISE EXCEPTION 'Identifiant déjà utilisé'; END IF;
  RETURN jsonb_build_object('revision',old.revision,'replayed',true);
 END IF;
 -- A single row lock per session serializes initialization, phase advances, and adjustments.
 PERFORM 1 FROM public.sessions WHERE id=p_session AND status='draft' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session préparée introuvable'; END IF;
 SELECT v.config INTO cfg FROM public.pp_session_scenario_projection p JOIN public.pp_scenario_versions v ON v.id=p.scenario_version_id WHERE p.session_id=p_session;
 IF NOT FOUND OR NOT public.pp_scenario_config_valid(cfg) THEN RAISE EXCEPTION 'Scénario générique absent ou invalide'; END IF;
 n:=jsonb_array_length(cfg->'phases');
 SELECT * INTO rt FROM public.pp_generic_runtime WHERE session_id=p_session;
 IF p_action='start' THEN
  IF FOUND OR p_expected<>0 THEN RAISE EXCEPTION 'Partie déjà initialisée'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.teams WHERE session_id=p_session) THEN RAISE EXCEPTION 'Aucune équipe'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cfg->'indicators')) THEN RAISE EXCEPTION 'Configurez au moins un indicateur'; END IF;
  FOR indic IN SELECT value FROM jsonb_array_elements(cfg->'indicators') LOOP
   IF jsonb_typeof(indic->'initialValue')<>'number' OR NOT ((indic->>'initialValue')::numeric BETWEEN -1000000000000000 AND 1000000000000000) OR (jsonb_typeof(indic->'target')='number' AND NOT ((indic->>'target')::numeric BETWEEN -1000000000000000 AND 1000000000000000)) THEN RAISE EXCEPTION 'Valeur initiale ou seuil invalide : %',indic->>'title'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(cfg->'events') AS e WHERE e->'phaseId'='null'::jsonb) THEN RAISE EXCEPTION 'Attribuez une phase à chaque événement avant démarrage'; END IF;
  INSERT INTO public.pp_generic_runtime(session_id,phase_index,status,revision) VALUES(p_session,1,'running',1);
  FOR team_rec IN SELECT id FROM public.teams WHERE session_id=p_session LOOP
   FOR indic IN SELECT value FROM jsonb_array_elements(cfg->'indicators') LOOP
    threshold:=CASE indic->>'direction' WHEN 'min' THEN CASE WHEN (indic->>'initialValue')::numeric >= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END WHEN 'max' THEN CASE WHEN (indic->>'initialValue')::numeric <= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END ELSE 'none' END;
    INSERT INTO public.pp_generic_values(session_id,team_id,indicator_id,value,threshold_state) VALUES(p_session,team_rec.id,indic->>'id',(indic->>'initialValue')::numeric,threshold);
   END LOOP;
  END LOOP;
  next_phase:=1;next_rev:=1;
 ELSE
  IF NOT FOUND OR rt.status<>'running' OR rt.revision<>p_expected THEN RAISE EXCEPTION 'Partie non active ou révision obsolète'; END IF;
  next_rev:=rt.revision+1;next_phase:=rt.phase_index;
  IF p_action='advance' THEN IF rt.phase_index>=n THEN RAISE EXCEPTION 'Dernière phase : terminer la partie'; END IF; next_phase:=rt.phase_index+1;
  ELSIF p_action='finish' THEN IF rt.phase_index<>n THEN RAISE EXCEPTION 'Terminez les phases avant le bilan'; END IF;
  ELSIF p_action='adjust' THEN
   IF NOT EXISTS(SELECT 1 FROM public.teams WHERE id=p_team AND session_id=p_session) THEN RAISE EXCEPTION 'Équipe hors session'; END IF;
   SELECT value INTO indic FROM jsonb_array_elements(cfg->'indicators') WHERE value->>'id'=p_indicator;
   IF NOT FOUND THEN RAISE EXCEPTION 'Indicateur inconnu'; END IF;
   threshold:=CASE indic->>'direction' WHEN 'min' THEN CASE WHEN p_value >= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END WHEN 'max' THEN CASE WHEN p_value <= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END ELSE 'none' END;
   UPDATE public.pp_generic_values SET value=p_value,threshold_state=threshold WHERE session_id=p_session AND team_id=p_team AND indicator_id=p_indicator;
   IF NOT FOUND THEN RAISE EXCEPTION 'Jauge non initialisée'; END IF;
  END IF;
  UPDATE public.pp_generic_runtime SET phase_index=next_phase,status=CASE WHEN p_action='finish' THEN 'finished' ELSE 'running' END,revision=next_rev,updated_at=now() WHERE session_id=p_session;
 END IF;
 IF p_action IN('start','advance') THEN
  phase:=cfg->'phases'->(next_phase-1);
  FOR item IN SELECT value FROM jsonb_array_elements(cfg->'events') WHERE value->>'phaseId'=phase->>'id' LOOP
   INSERT INTO public.pp_generic_released_events(session_id,event_id,phase_index,title,description) VALUES(p_session,item->>'id',next_phase,item->>'title',item->>'description');
  END LOOP;
 END IF;
 INSERT INTO public.pp_generic_actions(request_id,session_id,actor,action,payload,revision) VALUES(p_request,p_session,auth.uid(),p_action,payload,next_rev);
 RETURN jsonb_build_object('revision',next_rev,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.pp_generic_command(uuid,uuid,integer,text,uuid,text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_generic_command(uuid,uuid,integer,text,uuid,text,numeric) TO authenticated;
-- Existing legacy guard still blocks starting the fixed engine for these sessions. Also freeze team roster and
-- legacy phase metadata after generic initialization to avoid unmatched indicators or conflicting displays.
CREATE FUNCTION public.pp_generic_roster_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id=NEW.session_id) THEN PERFORM 1 FROM public.sessions WHERE id=NEW.session_id FOR UPDATE; END IF;
  IF EXISTS(SELECT 1 FROM public.pp_generic_runtime WHERE session_id=NEW.session_id) THEN RAISE EXCEPTION 'Équipes figées après lancement générique'; END IF; RETURN NEW;
 ELSIF TG_OP='DELETE' THEN
  IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id=OLD.session_id) THEN PERFORM 1 FROM public.sessions WHERE id=OLD.session_id FOR UPDATE; END IF;
  IF EXISTS(SELECT 1 FROM public.pp_generic_runtime WHERE session_id=OLD.session_id) THEN RAISE EXCEPTION 'Équipes figées après lancement générique'; END IF; RETURN OLD;
 ELSE
  IF NEW.session_id IS DISTINCT FROM OLD.session_id THEN
   IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id IN(NEW.session_id,OLD.session_id)) THEN PERFORM 1 FROM public.sessions WHERE id IN(NEW.session_id,OLD.session_id) ORDER BY id FOR UPDATE; END IF;
   IF EXISTS(SELECT 1 FROM public.pp_generic_runtime WHERE session_id IN(NEW.session_id,OLD.session_id)) THEN RAISE EXCEPTION 'Équipes figées après lancement générique'; END IF;
  END IF; RETURN NEW;
 END IF; END $$;
CREATE TRIGGER pp_generic_roster_guard BEFORE INSERT OR DELETE OR UPDATE OF session_id ON public.teams FOR EACH ROW EXECUTE FUNCTION public.pp_generic_roster_guard();
REVOKE ALL ON FUNCTION public.pp_generic_roster_guard() FROM PUBLIC,anon,authenticated;
-- Keep the generic runtime independent of legacy phase/timer fields and gauges.
CREATE FUNCTION public.pp_generic_legacy_controls_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id=OLD.id) AND (NEW.current_phase IS DISTINCT FROM OLD.current_phase OR NEW.timer_ends_at IS DISTINCT FROM OLD.timer_ends_at OR NEW.timer_remaining_seconds IS DISTINCT FROM OLD.timer_remaining_seconds) THEN RAISE EXCEPTION 'Utilisez le moteur générique'; END IF; RETURN NEW; END $$;
CREATE TRIGGER pp_generic_legacy_controls_guard BEFORE UPDATE OF current_phase,timer_ends_at,timer_remaining_seconds ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.pp_generic_legacy_controls_guard();
REVOKE ALL ON FUNCTION public.pp_generic_legacy_controls_guard() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.pp_generic_legacy_crisis_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id=NEW.session_id) THEN RAISE EXCEPTION 'Les événements du scénario générique sont déclenchés par phase'; END IF; RETURN NEW; END $$;
CREATE TRIGGER pp_generic_legacy_crisis_guard BEFORE INSERT OR UPDATE ON public.paradoxes FOR EACH ROW EXECUTE FUNCTION public.pp_generic_legacy_crisis_guard();
REVOKE ALL ON FUNCTION public.pp_generic_legacy_crisis_guard() FROM PUBLIC,anon,authenticated;
-- One statement-snapshot, RLS-preserving read API. Never accesses private scenario config.
CREATE FUNCTION public.pp_generic_snapshot(p_session uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('projection',p.public_config,'runtime',(SELECT to_jsonb(r) FROM public.pp_generic_runtime r WHERE r.session_id=p_session),'values',COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.team_id,v.indicator_id) FROM public.pp_generic_values v WHERE v.session_id=p_session),'[]'::jsonb),'events',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.phase_index,e.event_id) FROM public.pp_generic_released_events e WHERE e.session_id=p_session),'[]'::jsonb)) FROM public.pp_session_scenario_projection p WHERE p.session_id=p_session;
$$;
REVOKE ALL ON FUNCTION public.pp_generic_snapshot(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_generic_snapshot(uuid) TO authenticated;
COMMIT;
