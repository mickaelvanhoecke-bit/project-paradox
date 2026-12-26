-- Candidate only; after generic-engine.sql. Explicit GM-reviewed, scenario-defined deltas.
BEGIN;
CREATE TABLE public.pp_generic_decisions (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES public.pp_generic_runtime(session_id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
 phase_index integer NOT NULL CHECK(phase_index>0),
 event_id text,
 decision_text text NOT NULL CHECK(length(btrim(decision_text)) BETWEEN 1 AND 8000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
 feedback text CHECK(length(feedback)<=8000),
 effects jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(effects)='object'),
 submitted_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 resolve_request uuid UNIQUE,
 resolved_revision integer,
 CHECK((status='pending' AND resolved_at IS NULL AND resolve_request IS NULL AND resolved_revision IS NULL AND feedback IS NULL AND effects='{}'::jsonb)
 OR (status IN ('accepted','rejected') AND resolved_at IS NOT NULL AND resolve_request IS NOT NULL AND resolved_revision IS NOT NULL AND feedback IS NOT NULL)),
 CHECK(status<>'rejected' OR effects='{}'::jsonb),
 FOREIGN KEY(session_id,event_id) REFERENCES public.pp_generic_released_events(session_id,event_id)
);
ALTER TABLE public.pp_generic_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pp_generic_decisions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pp_generic_decisions TO authenticated;
CREATE POLICY pp_generic_decisions_read ON public.pp_generic_decisions FOR SELECT TO authenticated
 USING((SELECT public.is_gm()) OR (SELECT public.get_my_role())='candide' OR
 ((SELECT public.get_my_role())='team' AND session_id=(SELECT public.pp_my_session_id()) AND team_id=(SELECT public.pp_my_team_id())));
CREATE INDEX pp_generic_decision_scope ON public.pp_generic_decisions(session_id,phase_index,status);
CREATE INDEX pp_generic_decision_team ON public.pp_generic_decisions(team_id,session_id);
-- Shared team account is derived from the authenticated profile, never supplied by the browser.
CREATE FUNCTION public.pp_generic_submit_decision(p_session uuid,p_request uuid,p_phase integer,p_event text,p_text text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid; r public.pp_generic_runtime%ROWTYPE; old public.pp_generic_decisions%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'team' THEN RAISE EXCEPTION 'Réservé aux équipes actives'; END IF;
 t:=public.pp_my_team_id();
 IF t IS NULL OR p_session IS DISTINCT FROM public.pp_my_session_id() OR p_request IS NULL OR p_phase IS NULL
 OR p_text IS NULL OR length(btrim(p_text)) NOT BETWEEN 1 AND 8000 THEN RAISE EXCEPTION 'Décision invalide'; END IF;
 -- Match the lock order of the generic lifecycle; a submission cannot race the phase change.
 PERFORM 1 FROM public.sessions WHERE id=p_session AND status='draft' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session préparée introuvable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,3));
 SELECT * INTO old FROM public.pp_generic_decisions WHERE id=p_request;
 IF FOUND THEN
  IF old.session_id<>p_session OR old.team_id<>t OR old.phase_index<>p_phase OR old.event_id IS DISTINCT FROM p_event OR old.decision_text<>btrim(p_text) THEN RAISE EXCEPTION 'Identifiant déjà utilisé'; END IF;
  RETURN jsonb_build_object('id',old.id,'status',old.status,'replayed',true);
 END IF;
 SELECT * INTO r FROM public.pp_generic_runtime WHERE session_id=p_session;
 IF NOT FOUND OR r.status<>'running' OR r.phase_index<>p_phase THEN RAISE EXCEPTION 'Phase inactive ou modifiée'; END IF;
 IF p_event IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.pp_generic_released_events WHERE session_id=p_session AND event_id=p_event AND phase_index=p_phase) THEN RAISE EXCEPTION 'Événement non révélé dans cette phase'; END IF;
 IF (SELECT count(*) FROM public.pp_generic_decisions WHERE session_id=p_session AND team_id=t AND phase_index=p_phase)>=20 THEN RAISE EXCEPTION 'Limite de 20 décisions par équipe et phase atteinte'; END IF;
 INSERT INTO public.pp_generic_decisions(id,session_id,team_id,phase_index,event_id,decision_text) VALUES(p_request,p_session,t,p_phase,p_event,btrim(p_text));
 RETURN jsonb_build_object('id',p_request,'status','pending','replayed',false);
END $$;
CREATE FUNCTION public.pp_generic_review_decision(p_session uuid,p_decision uuid,p_request uuid,p_expected integer,p_accept boolean,p_feedback text,p_effects jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.pp_generic_decisions%ROWTYPE; r public.pp_generic_runtime%ROWTYPE; cfg jsonb; e record; indic jsonb; delta numeric; new_value numeric; threshold text; rev integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu actif'; END IF;
 IF p_session IS NULL OR p_decision IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<1 OR p_accept IS NULL
 OR p_feedback IS NULL OR length(btrim(p_feedback)) NOT BETWEEN 1 AND 8000 OR p_effects IS NULL OR jsonb_typeof(p_effects)<>'object'
 OR octet_length(p_effects::text)>26000 OR (NOT p_accept AND p_effects<>'{}'::jsonb) THEN RAISE EXCEPTION 'Arbitrage invalide'; END IF;
 PERFORM 1 FROM public.sessions WHERE id=p_session AND status='draft' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session préparée introuvable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,4));
 SELECT * INTO d FROM public.pp_generic_decisions WHERE id=p_decision AND session_id=p_session FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Décision introuvable'; END IF;
 IF d.status<>'pending' THEN
  IF d.resolve_request=p_request AND d.feedback=btrim(p_feedback) AND d.effects=p_effects AND d.status=(CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END) AND d.resolved_revision=p_expected+1 THEN
   RETURN jsonb_build_object('id',d.id,'status',d.status,'revision',d.resolved_revision,'replayed',true);
  END IF;
  RAISE EXCEPTION 'Décision déjà arbitrée';
 END IF;
 SELECT * INTO r FROM public.pp_generic_runtime WHERE session_id=p_session;
 IF NOT FOUND OR r.status<>'running' OR r.phase_index<>d.phase_index OR r.revision<>p_expected THEN RAISE EXCEPTION 'Phase inactive ou révision obsolète'; END IF;
 SELECT v.config INTO cfg FROM public.pp_session_scenario_projection p JOIN public.pp_scenario_versions v ON v.id=p.scenario_version_id WHERE p.session_id=p_session;
 IF NOT FOUND THEN RAISE EXCEPTION 'Scénario indisponible'; END IF;
 -- The GM chooses explicit increments, the server applies all of them atomically using immutable scenario thresholds.
 -- No model/LLM can submit a score; no cross-team write or unknown indicator is allowed.
 FOR e IN SELECT key,value FROM jsonb_each(p_effects) LOOP
  IF jsonb_typeof(e.value)<>'number' THEN RAISE EXCEPTION 'Effet numérique obligatoire'; END IF;
  delta:=(e.value#>>'{}')::numeric;
  IF NOT(delta BETWEEN -1000000000000000 AND 1000000000000000) THEN RAISE EXCEPTION 'Effet hors limites'; END IF;
  SELECT value INTO indic FROM jsonb_array_elements(cfg->'indicators') WHERE value->>'id'=e.key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Indicateur inconnu'; END IF;
  SELECT value+delta INTO new_value FROM public.pp_generic_values WHERE session_id=p_session AND team_id=d.team_id AND indicator_id=e.key;
  IF NOT FOUND OR NOT(new_value BETWEEN -1000000000000000 AND 1000000000000000) THEN RAISE EXCEPTION 'Valeur de jauge hors limites'; END IF;
  threshold:=CASE indic->>'direction' WHEN 'min' THEN CASE WHEN new_value >= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END WHEN 'max' THEN CASE WHEN new_value <= (indic->>'target')::numeric THEN 'met' ELSE 'unmet' END ELSE 'none' END;
  UPDATE public.pp_generic_values SET value=new_value,threshold_state=threshold WHERE session_id=p_session AND team_id=d.team_id AND indicator_id=e.key;
 END LOOP;
 rev:=r.revision+1;
 UPDATE public.pp_generic_runtime SET revision=rev,updated_at=now() WHERE session_id=p_session;
 UPDATE public.pp_generic_decisions SET status=CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END,feedback=btrim(p_feedback),effects=p_effects,resolved_at=now(),resolve_request=p_request,resolved_revision=rev WHERE id=d.id;
 RETURN jsonb_build_object('id',d.id,'status',CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END,'revision',rev,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.pp_generic_submit_decision(uuid,uuid,integer,text,text),public.pp_generic_review_decision(uuid,uuid,uuid,integer,boolean,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_generic_submit_decision(uuid,uuid,integer,text,text),public.pp_generic_review_decision(uuid,uuid,uuid,integer,boolean,text,jsonb) TO authenticated;
-- Do not strand unresolved decisions by leaving their phase; no automatic validation.
CREATE FUNCTION public.pp_generic_pending_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF (NEW.phase_index IS DISTINCT FROM OLD.phase_index OR NEW.status IS DISTINCT FROM OLD.status) AND EXISTS(SELECT 1 FROM public.pp_generic_decisions WHERE session_id=OLD.session_id AND phase_index=OLD.phase_index AND status='pending') THEN RAISE EXCEPTION 'Arbitrez les décisions en attente avant de quitter cette phase'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER pp_generic_pending_guard BEFORE UPDATE OF phase_index,status ON public.pp_generic_runtime FOR EACH ROW EXECUTE FUNCTION public.pp_generic_pending_guard();
REVOKE ALL ON FUNCTION public.pp_generic_pending_guard() FROM PUBLIC,anon,authenticated;
-- The old app's read model remains unchanged; only the generic RLS snapshot gains decisions.
CREATE OR REPLACE FUNCTION public.pp_generic_snapshot(p_session uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('projection',p.public_config,'runtime',(SELECT to_jsonb(r) FROM public.pp_generic_runtime r WHERE r.session_id=p_session),'values',COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.team_id,v.indicator_id) FROM public.pp_generic_values v WHERE v.session_id=p_session),'[]'::jsonb),'events',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.phase_index,e.event_id) FROM public.pp_generic_released_events e WHERE e.session_id=p_session),'[]'::jsonb),'decisions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'session_id',d.session_id,'team_id',d.team_id,'phase_index',d.phase_index,'event_id',d.event_id,'decision_text',d.decision_text,'status',d.status,'feedback',d.feedback,'effects',d.effects,'submitted_at',d.submitted_at,'resolved_at',d.resolved_at) ORDER BY d.submitted_at,d.id) FROM public.pp_generic_decisions d WHERE d.session_id=p_session),'[]'::jsonb)) FROM public.pp_session_scenario_projection p WHERE p.session_id=p_session;
$$;
REVOKE ALL ON FUNCTION public.pp_generic_snapshot(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_generic_snapshot(uuid) TO authenticated;
COMMIT;
