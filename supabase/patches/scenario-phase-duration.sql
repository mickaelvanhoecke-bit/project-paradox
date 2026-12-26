-- Add optional phase.durationMinutes. No table changes, no row writes; old version/projection unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION public.pp_scenario_config_valid(c jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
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
    IF e-ARRAY['id','title','description','durationMinutes']<>'{}'::jsonb THEN RETURN false; END IF;
    IF e ? 'durationMinutes' AND e->'durationMinutes'<>'null'::jsonb THEN
      IF jsonb_typeof(e->'durationMinutes')<>'number' THEN RETURN false; END IF;
      IF (e->>'durationMinutes')::numeric NOT BETWEEN 1 AND 1440 OR trunc((e->>'durationMinutes')::numeric)<>(e->>'durationMinutes')::numeric THEN RETURN false; END IF;
    END IF;
    phase_ids:=array_append(phase_ids,e->>'id');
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
-- Public config is deliberately narrow; no context, descriptions, source, notes, thresholds or future events. Optional indicative duration is participant-visible.
CREATE OR REPLACE FUNCTION public.pp_scenario_public(c jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT jsonb_build_object('schemaVersion','1.0','title',c->'title','objectives',c->'objectives','constraints',c->'constraints','phases',COALESCE((SELECT jsonb_agg((jsonb_build_object('id',p->'id','title',p->'title') || CASE WHEN jsonb_typeof(p->'durationMinutes')='number' THEN jsonb_build_object('durationMinutes',p->'durationMinutes') ELSE '{}'::jsonb END) ORDER BY ord) FROM jsonb_array_elements(c->'phases') WITH ORDINALITY AS x(p,ord)),'[]'::jsonb),'indicators',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i->'id','title',i->'title','unit',i->'unit') ORDER BY ord) FROM jsonb_array_elements(c->'indicators') WITH ORDINALITY AS x(i,ord)),'[]'::jsonb)) $$;

COMMIT;
