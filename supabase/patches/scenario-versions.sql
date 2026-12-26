-- Additive, isolated-validation-only migration. Existing scenarios, promotions, data unchanged.
BEGIN;
CREATE FUNCTION public.pp_scenario_text(v jsonb, lim integer, required boolean DEFAULT true) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT COALESCE(jsonb_typeof(v)='string' AND length(v#>>'{}')<=lim AND (NOT required OR length(btrim(v#>>'{}'))>0),false) $$;
CREATE FUNCTION public.pp_scenario_config_valid(c jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; v jsonb; e jsonb; ids text[]; phase_ids text[]:=ARRAY[]::text[];
BEGIN
 IF c IS NULL OR jsonb_typeof(c)<>'object' OR octet_length(c::text)>260000 OR c->>'schemaVersion' IS DISTINCT FROM '1.0' THEN RETURN false; END IF;
 IF c - ARRAY['schemaVersion','title','context','objectives','constraints','phases','indicators','events'] <> '{}'::jsonb OR NOT (c ?& ARRAY['schemaVersion','title','context','objectives','constraints','phases','indicators','events']) THEN RETURN false; END IF;
 IF NOT public.pp_scenario_text(c->'title',180) OR NOT public.pp_scenario_text(c->'context',20000,false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['objectives','constraints','phases','indicators','events'] LOOP
  v:=c->k;
  IF jsonb_typeof(v)<>'array' THEN RETURN false; END IF;
  IF jsonb_array_length(v)>250 OR (k IN('objectives','phases') AND jsonb_array_length(v)=0) OR (k IN('objectives','constraints') AND jsonb_array_length(v)>200) THEN RETURN false; END IF;
  ids:=ARRAY[]::text[];
  FOR e IN SELECT value FROM jsonb_array_elements(v) LOOP
   IF k IN ('objectives','constraints') THEN IF NOT public.pp_scenario_text(e,8000) THEN RETURN false; END IF; CONTINUE; END IF;
   IF jsonb_typeof(e)<>'object' OR NOT (e ?& ARRAY['id','title','description']) OR NOT public.pp_scenario_text(e->'id',100) OR (e->>'id')!~'^[-a-zA-Z0-9_]{1,100}$' OR (e->>'id')=ANY(ids) OR NOT public.pp_scenario_text(e->'title',180) OR NOT public.pp_scenario_text(e->'description',20000,false) THEN RETURN false; END IF;
   ids:=array_append(ids,e->>'id');
   IF k='phases' THEN
    IF e-ARRAY['id','title','description']<>'{}'::jsonb THEN RETURN false; END IF; phase_ids:=array_append(phase_ids,e->>'id');
   ELSIF k='events' THEN
    IF e-ARRAY['id','title','description','phaseId']<>'{}'::jsonb OR NOT (e ? 'phaseId') OR (e->'phaseId'<>'null'::jsonb AND (jsonb_typeof(e->'phaseId')<>'string' OR NOT ((e->>'phaseId')=ANY(phase_ids)))) THEN RETURN false; END IF;
   ELSE
    IF e-ARRAY['id','title','description','unit','initialValue','target','direction']<>'{}'::jsonb OR NOT (e ?& ARRAY['unit','initialValue']) OR NOT public.pp_scenario_text(e->'unit',24,false) OR jsonb_typeof(e->'initialValue') NOT IN('number','null') OR (e ? 'target' AND jsonb_typeof(e->'target') NOT IN('number','null')) OR (e ? 'direction' AND e->'direction'<>'null'::jsonb AND (jsonb_typeof(e->'direction')<>'string' OR e->>'direction' NOT IN('min','max'))) THEN RETURN false; END IF;
    IF (COALESCE(e->'target','null'::jsonb)<>'null'::jsonb) IS DISTINCT FROM (COALESCE(e->'direction','null'::jsonb)<>'null'::jsonb) THEN RETURN false; END IF;
   END IF;
  END LOOP;
 END LOOP;
 RETURN true;
EXCEPTION WHEN others THEN RETURN false;
END $$;
-- Public config is deliberately narrow; no context, descriptions, source, notes, thresholds or future events.
CREATE FUNCTION public.pp_scenario_public(c jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT jsonb_build_object('schemaVersion','1.0','title',c->'title','objectives',c->'objectives','constraints',c->'constraints','phases',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p->'id','title',p->'title') ORDER BY ord) FROM jsonb_array_elements(c->'phases') WITH ORDINALITY AS x(p,ord)),'[]'::jsonb),'indicators',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i->'id','title',i->'title','unit',i->'unit') ORDER BY ord) FROM jsonb_array_elements(c->'indicators') WITH ORDINALITY AS x(i,ord)),'[]'::jsonb)) $$;
CREATE TABLE public.pp_scenario_families (
 scenario_id uuid PRIMARY KEY REFERENCES public.scenarios(id), created_by uuid NOT NULL REFERENCES public.profiles(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.pp_scenario_versions (
 id uuid PRIMARY KEY, scenario_id uuid NOT NULL REFERENCES public.pp_scenario_families(scenario_id), version integer NOT NULL CHECK(version>0), config jsonb NOT NULL CHECK(public.pp_scenario_config_valid(config)), created_by uuid NOT NULL REFERENCES public.profiles(id), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(scenario_id,version), UNIQUE(id,scenario_id)
);
CREATE TABLE public.pp_session_scenario_projection (
 session_id uuid PRIMARY KEY REFERENCES public.sessions(id) ON DELETE CASCADE,
 scenario_version_id uuid NOT NULL REFERENCES public.pp_scenario_versions(id), public_config jsonb NOT NULL,
 request_id uuid NOT NULL UNIQUE, prepared_by uuid NOT NULL REFERENCES public.profiles(id), prepared_at timestamptz NOT NULL DEFAULT now(),
 requested_budget numeric NOT NULL, requested_count integer NOT NULL
);
ALTER TABLE public.pp_scenario_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pp_scenario_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pp_session_scenario_projection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pp_scenario_families,public.pp_scenario_versions,public.pp_session_scenario_projection FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.pp_scenario_families,public.pp_scenario_versions,public.pp_session_scenario_projection TO authenticated;
GRANT SELECT ON public.pp_session_scenario_projection TO service_role;
CREATE POLICY pp_family_read ON public.pp_scenario_families FOR SELECT TO authenticated USING((SELECT public.is_gm()));
CREATE POLICY pp_family_insert ON public.pp_scenario_families FOR INSERT TO authenticated WITH CHECK((SELECT public.is_gm()) AND created_by=(SELECT auth.uid()));
CREATE POLICY pp_version_read ON public.pp_scenario_versions FOR SELECT TO authenticated USING((SELECT public.is_gm()));
CREATE POLICY pp_version_insert ON public.pp_scenario_versions FOR INSERT TO authenticated WITH CHECK((SELECT public.is_gm()) AND created_by=(SELECT auth.uid()));
CREATE POLICY pp_projection_read ON public.pp_session_scenario_projection FOR SELECT TO authenticated USING((SELECT public.is_gm()) OR (SELECT public.get_my_role())='candide' OR ((SELECT public.get_my_role())='team' AND session_id=(SELECT public.pp_my_session_id())));
-- Constrain even direct GM writes to the exact projection of the selected immutable version, bound to the session.
CREATE POLICY pp_projection_insert ON public.pp_session_scenario_projection FOR INSERT TO authenticated WITH CHECK((SELECT public.is_gm()) AND prepared_by=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.pp_scenario_versions v JOIN public.sessions s ON s.scenario_id=v.scenario_id WHERE v.id=scenario_version_id AND s.id=session_id AND s.status='draft' AND public.pp_scenario_public(v.config)=public_config));
CREATE INDEX pp_version_family_idx ON public.pp_scenario_versions(scenario_id,version DESC);
CREATE INDEX pp_projection_version_idx ON public.pp_session_scenario_projection(scenario_version_id);
CREATE FUNCTION public.pp_save_scenario_version(p_scenario_id uuid,p_expected_version integer,p_request_id uuid,p_config jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE family uuid; latest integer; old public.pp_scenario_versions%ROWTYPE;
BEGIN
 IF NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu'; END IF;
 IF p_request_id IS NULL OR p_expected_version IS NULL OR p_expected_version<0 OR NOT public.pp_scenario_config_valid(p_config) THEN RAISE EXCEPTION 'Brouillon invalide'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 SELECT * INTO old FROM public.pp_scenario_versions WHERE id=p_request_id;
 IF FOUND THEN
  IF old.created_by<>auth.uid() OR old.config<>p_config OR old.version<>p_expected_version+1 OR (p_scenario_id IS NOT NULL AND old.scenario_id<>p_scenario_id) OR (p_scenario_id IS NULL AND p_expected_version<>0) THEN RAISE EXCEPTION 'Identifiant de requête déjà utilisé'; END IF;
  RETURN jsonb_build_object('scenarioId',old.scenario_id,'versionId',old.id,'version',old.version);
 END IF;
 IF p_scenario_id IS NULL THEN
  IF p_expected_version<>0 THEN RAISE EXCEPTION 'Version initiale invalide'; END IF;
  INSERT INTO public.scenarios(title,description,config,is_active) VALUES(p_config->>'title',NULL,'{}'::jsonb,false) RETURNING id INTO family;
  INSERT INTO public.pp_scenario_families(scenario_id,created_by) VALUES(family,auth.uid());
 ELSE
  SELECT scenario_id INTO family FROM public.pp_scenario_families WHERE scenario_id=p_scenario_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Scénario de Studio introuvable'; END IF;
  PERFORM 1 FROM public.scenarios WHERE id=family FOR UPDATE;
 END IF;
 SELECT COALESCE(max(version),0) INTO latest FROM public.pp_scenario_versions WHERE scenario_id=family;
 IF latest<>p_expected_version THEN RAISE EXCEPTION 'Version modifiée : rechargez le dernier brouillon'; END IF;
 INSERT INTO public.pp_scenario_versions(id,scenario_id,version,config,created_by) VALUES(p_request_id,family,latest+1,p_config,auth.uid());
 RETURN jsonb_build_object('scenarioId',family,'versionId',p_request_id,'version',latest+1);
END $$;
-- Prepare a NEW draft session only. It is intentionally not launchable by the legacy game engine.
CREATE FUNCTION public.pp_prepare_scenario_session(p_version_id uuid,p_public jsonb,p_name text,p_budget numeric,p_count integer,p_request_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v public.pp_scenario_versions%ROWTYPE; old public.pp_session_scenario_projection%ROWTYPE; session uuid; i integer; labels text[]:=ARRAY['Alpha','Bêta','Gamma','Delta','Epsilon','Zêta'];
BEGIN
 IF NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu'; END IF;
 IF p_request_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR p_budget IS NULL OR p_budget<10000 OR p_budget>100000000 OR p_count IS NULL OR p_count<1 OR p_count>12 THEN RAISE EXCEPTION 'Paramètres de promotion invalides'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,1));
 SELECT * INTO v FROM public.pp_scenario_versions WHERE id=p_version_id;
 IF NOT FOUND OR p_public IS DISTINCT FROM public.pp_scenario_public(v.config) THEN RAISE EXCEPTION 'Projection publique non confirmée'; END IF;
 SELECT * INTO old FROM public.pp_session_scenario_projection WHERE request_id=p_request_id;
 IF FOUND THEN
  IF old.prepared_by<>auth.uid() OR old.scenario_version_id<>p_version_id OR old.requested_budget<>p_budget OR old.requested_count<>p_count OR NOT EXISTS(SELECT 1 FROM public.sessions WHERE id=old.session_id AND name=btrim(p_name)) THEN RAISE EXCEPTION 'Identifiant de requête déjà utilisé'; END IF;
  RETURN old.session_id;
 END IF;
 INSERT INTO public.sessions(scenario_id,name,status,current_phase,timer_ends_at,created_by) VALUES(v.scenario_id,btrim(p_name),'draft',1,NULL,auth.uid()) RETURNING id INTO session;
 INSERT INTO public.pp_session_scenario_projection(session_id,scenario_version_id,public_config,request_id,prepared_by,requested_budget,requested_count) VALUES(session,v.id,p_public,p_request_id,auth.uid(),p_budget,p_count);
 FOR i IN 1..p_count LOOP
  INSERT INTO public.teams(session_id,name,budget_initial,budget_current,carbon_score,cannibalization_rate) VALUES(session,'Équipe '||COALESCE(labels[i],i::text),p_budget,p_budget,30,5);
 END LOOP;
 RETURN session;
END $$;
-- Prevent the legacy fixed-3-gauge engine from launching a scenario it cannot yet model.
CREATE FUNCTION public.pp_prepared_session_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.pp_session_scenario_projection WHERE session_id=OLD.id) AND (NEW.status<>'draft' OR NEW.scenario_id IS DISTINCT FROM OLD.scenario_id) THEN RAISE EXCEPTION 'Scénario générique préparé : moteur de jeu à valider avant lancement'; END IF; RETURN NEW; END $$;
CREATE TRIGGER pp_prepared_session_guard BEFORE UPDATE OF status,scenario_id ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.pp_prepared_session_guard();
REVOKE ALL ON FUNCTION public.pp_scenario_text(jsonb,integer,boolean),public.pp_scenario_config_valid(jsonb),public.pp_scenario_public(jsonb),public.pp_save_scenario_version(uuid,integer,uuid,jsonb),public.pp_prepare_scenario_session(uuid,jsonb,text,numeric,integer,uuid),public.pp_prepared_session_guard() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_scenario_text(jsonb,integer,boolean),public.pp_scenario_config_valid(jsonb),public.pp_scenario_public(jsonb),public.pp_save_scenario_version(uuid,integer,uuid,jsonb),public.pp_prepare_scenario_session(uuid,jsonb,text,numeric,integer,uuid),public.pp_prepared_session_guard() TO authenticated;
COMMIT;
