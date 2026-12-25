-- DRAFT ONLY. Apply to a disposable database first. No data rows are deleted.
BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
-- Migrate an existing unambiguous membership, never pick an arbitrary team.
WITH assigned AS (SELECT user_id, (array_agg(team_id))[1] AS team_id FROM public.team_members GROUP BY user_id HAVING count(*)=1)
UPDATE public.profiles p SET team_id=a.team_id FROM assigned a WHERE p.id=a.user_id AND p.role='team' AND p.team_id IS NULL;
-- An inactive legacy rule always takes precedence over a previously active profile.
UPDATE public.profiles p SET active=false FROM auth.users u JOIN public.user_access_rules r ON lower(r.email::text)=lower(u.email::text) WHERE p.id=u.id AND r.active=false;
CREATE UNIQUE INDEX IF NOT EXISTS pp_one_account_per_team ON public.profiles(team_id) WHERE role='team' AND team_id IS NOT NULL;
-- Preserve both historical and current spellings; the frontend writes canonical categories.
ALTER TABLE public.observations DROP CONSTRAINT observations_category_check;
ALTER TABLE public.observations ADD CONSTRAINT observations_category_check CHECK (category IN ('note','ai_alert','gm_note','ia_alert'));

CREATE OR REPLACE FUNCTION public.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.role FROM public.profiles p WHERE p.id=auth.uid() AND p.active
 AND NOT EXISTS (SELECT 1 FROM public.user_access_rules r WHERE lower(r.email)=lower(auth.jwt()->>'email') AND NOT r.active);
$$;
CREATE OR REPLACE FUNCTION public.is_gm() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE(public.get_my_role()='gm',false);
$$;
CREATE OR REPLACE FUNCTION public.pp_my_team_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.team_id FROM public.profiles p WHERE p.id=auth.uid() AND public.get_my_role()='team';
$$;
CREATE OR REPLACE FUNCTION public.pp_my_session_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT t.session_id FROM public.teams t WHERE t.id=public.pp_my_team_id();
$$;
CREATE OR REPLACE FUNCTION public.pp_can_submit_arbitrage(p_session uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ends_at timestamptz; cfg text; strict_lock boolean := false;
BEGIN
 IF p_session IS DISTINCT FROM public.pp_my_session_id() THEN RETURN false; END IF;
 SELECT timer_ends_at INTO ends_at FROM public.sessions WHERE id=p_session AND status='running';
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT content INTO cfg FROM public.observations WHERE session_id=p_session AND team_id IS NULL AND content LIKE '[SYS_CONFIG]%' ORDER BY created_at DESC,id DESC LIMIT 1;
 IF cfg IS NOT NULL THEN
   BEGIN strict_lock := COALESCE((btrim(substr(cfg,13))::jsonb->>'strict_lock')::boolean,false);
   EXCEPTION WHEN others THEN RETURN false; END;
 END IF;
 RETURN NOT strict_lock OR COALESCE(ends_at>now(),false);
END $$;
REVOKE ALL ON FUNCTION public.get_my_role(),public.is_gm(),public.pp_my_team_id(),public.pp_my_session_id(),public.pp_can_submit_arbitrage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role(),public.is_gm(),public.pp_my_team_id(),public.pp_my_session_id(),public.pp_can_submit_arbitrage(uuid) TO authenticated,service_role;

-- PostgreSQL permissive policies combine with OR; every superseded policy must be removed.
-- The scoped tables below were inspected before preparing this migration.
DO $$ DECLARE pol record; BEGIN
 FOR pol IN SELECT tablename,policyname FROM pg_policies WHERE schemaname='public' AND tablename IN ('profiles','scenarios','sessions','teams','team_members','paradoxes','observations','audit_logs','user_access_rules') LOOP
 EXECUTE format('DROP POLICY %I ON public.%I',pol.policyname,pol.tablename);
 END LOOP;
END $$;
CREATE POLICY pp_profile_read ON public.profiles FOR SELECT TO authenticated USING (id=auth.uid() OR public.is_gm());
CREATE POLICY pp_scenario_gm ON public.scenarios FOR ALL TO authenticated USING (public.is_gm()) WITH CHECK (public.is_gm());
CREATE POLICY pp_session_gm ON public.sessions FOR ALL TO authenticated USING (public.is_gm()) WITH CHECK (public.is_gm());
CREATE POLICY pp_session_team_read ON public.sessions FOR SELECT TO authenticated USING (id=public.pp_my_session_id());
CREATE POLICY pp_teams_gm ON public.teams FOR ALL TO authenticated USING (public.is_gm()) WITH CHECK (public.is_gm());
CREATE POLICY pp_team_read ON public.teams FOR SELECT TO authenticated USING (id=public.pp_my_team_id());
CREATE POLICY pp_members_read ON public.team_members FOR SELECT TO authenticated USING (public.is_gm() OR (user_id=auth.uid() AND team_id=public.pp_my_team_id()));
CREATE POLICY pp_paradoxes_gm ON public.paradoxes FOR ALL TO authenticated USING (public.is_gm()) WITH CHECK (public.is_gm());
CREATE POLICY pp_paradoxes_team_read ON public.paradoxes FOR SELECT TO authenticated USING (team_id=public.pp_my_team_id() AND session_id=public.pp_my_session_id());
CREATE POLICY pp_observations_gm ON public.observations FOR ALL TO authenticated USING (public.is_gm()) WITH CHECK (public.is_gm());
CREATE POLICY pp_observations_team_read ON public.observations FOR SELECT TO authenticated USING (session_id=public.pp_my_session_id() AND (team_id=public.pp_my_team_id() OR (team_id IS NULL AND (content LIKE '[SYS_CONFIG]%' OR content LIKE '[ANNONCE]%'))));
CREATE POLICY pp_observations_team_submit ON public.observations FOR INSERT TO authenticated WITH CHECK (
 author_id=auth.uid() AND team_id=public.pp_my_team_id() AND session_id=public.pp_my_session_id()
 AND category='note' AND content LIKE '[ARBITRAGE%' AND public.pp_can_submit_arbitrage(session_id)
);
CREATE POLICY pp_audit_gm_read ON public.audit_logs FOR SELECT TO authenticated USING (public.is_gm());
CREATE POLICY pp_access_read ON public.user_access_rules FOR SELECT TO authenticated USING (public.is_gm() OR lower(email)=lower(auth.jwt()->>'email'));
-- Account administration is server-only; no direct authenticated profile/role/access/membership writes.
-- RLS does not protect TRUNCATE. Remove table-level privileges not needed by web users.
REVOKE ALL ON public.profiles,public.scenarios,public.sessions,public.teams,public.team_members,public.paradoxes,public.observations,public.audit_logs,public.user_access_rules FROM anon;
REVOKE TRUNCATE,TRIGGER,REFERENCES ON public.profiles,public.scenarios,public.sessions,public.teams,public.team_members,public.paradoxes,public.observations,public.audit_logs,public.user_access_rules FROM authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.profiles,public.team_members,public.user_access_rules,public.audit_logs FROM authenticated;
GRANT SELECT ON public.profiles,public.team_members,public.user_access_rules,public.audit_logs TO authenticated;
-- Edge Function reads only these three tables directly with the server role. RPCs perform account changes.
GRANT SELECT ON public.sessions,public.teams,public.profiles TO service_role;


CREATE OR REPLACE FUNCTION public.pp_bind_team_account(p_user_id uuid,p_team_id uuid,p_email text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=p_user_id AND lower(email::text)=lower(p_email)) THEN RAISE EXCEPTION 'Compte Auth incohérent'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id=p_team_id) THEN RAISE EXCEPTION 'Équipe introuvable'; END IF;
 IF EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id AND role<>'team') THEN RAISE EXCEPTION 'Un compte administrateur ne peut être converti'; END IF;
 INSERT INTO public.profiles(id,role,team_id,active,display_name) VALUES (p_user_id,'team',p_team_id,true,(SELECT name FROM public.teams WHERE id=p_team_id))
 ON CONFLICT(id) DO UPDATE SET role='team',team_id=excluded.team_id,active=true,display_name=excluded.display_name;
 DELETE FROM public.team_members WHERE user_id=p_user_id AND team_id<>p_team_id;
 INSERT INTO public.team_members(team_id,user_id) VALUES(p_team_id,p_user_id) ON CONFLICT DO NOTHING;
 INSERT INTO public.user_access_rules(email,role,team_id,active,updated_at) VALUES(lower(p_email),'team',p_team_id,true,now())
 ON CONFLICT(email) DO UPDATE SET role='team',team_id=excluded.team_id,active=true,updated_at=now();
END $$;
CREATE OR REPLACE FUNCTION public.pp_set_team_access(p_user_id uuid,p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_email text; v_team uuid;
BEGIN
 SELECT u.email,p.team_id INTO v_email,v_team FROM public.profiles p JOIN auth.users u ON u.id=p.id WHERE p.id=p_user_id AND p.role='team' AND p.team_id IS NOT NULL;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Compte équipe introuvable'; END IF;
 UPDATE public.profiles SET active=p_active WHERE id=p_user_id AND role='team';
 INSERT INTO public.user_access_rules(email,role,team_id,active,updated_at) VALUES(lower(v_email),'team',v_team,p_active,now())
 ON CONFLICT(email) DO UPDATE SET active=excluded.active,role='team',team_id=excluded.team_id,updated_at=now();
END $$;
REVOKE ALL ON FUNCTION public.pp_bind_team_account(uuid,uuid,text),public.pp_set_team_access(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pp_bind_team_account(uuid,uuid,text),public.pp_set_team_access(uuid,boolean) TO service_role;

-- Create session plus all requested teams atomically. No Auth account is created here.
CREATE OR REPLACE FUNCTION public.pp_create_promotion(p_name text,p_budget numeric,p_count integer) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_session uuid; v_scenario uuid; i integer; labels text[] := ARRAY['Alpha','Bêta','Gamma','Delta','Epsilon','Zêta'];
BEGIN
 IF NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu'; END IF;
 IF length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR p_budget IS NULL OR p_budget<10000 OR p_budget>100000000 OR p_count IS NULL OR p_count<1 OR p_count>12 THEN RAISE EXCEPTION 'Paramètres de promotion invalides'; END IF;
 SELECT id INTO v_scenario FROM public.scenarios WHERE is_active ORDER BY created_at DESC LIMIT 1;
 IF v_scenario IS NULL THEN RAISE EXCEPTION 'Aucun scénario actif'; END IF;
 INSERT INTO public.sessions(scenario_id,name,status,current_phase,timer_ends_at,created_by) VALUES(v_scenario,btrim(p_name),'draft',1,NULL,auth.uid()) RETURNING id INTO v_session;
 FOR i IN 1..p_count LOOP
 INSERT INTO public.teams(session_id,name,budget_initial,budget_current,carbon_score,cannibalization_rate) VALUES(v_session,'Équipe '||COALESCE(labels[i],i::text),p_budget,p_budget,30,5);
 END LOOP;
 RETURN v_session;
END $$;
REVOKE ALL ON FUNCTION public.pp_create_promotion(text,numeric,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_create_promotion(text,numeric,integer) TO authenticated;
COMMIT;
