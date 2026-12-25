-- V4 draft; apply to validation only before explicit production approval.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK(role IN ('gm','facilitator','team','candide'));
ALTER TABLE public.profiles ADD CONSTRAINT pp_candide_no_team CHECK(role<>'candide' OR team_id IS NULL);
ALTER TABLE public.user_access_rules DROP CONSTRAINT user_access_rules_role_check;
ALTER TABLE public.user_access_rules ADD CONSTRAINT user_access_rules_role_check CHECK(role IN ('gm','team','candide'));
ALTER TABLE public.user_access_rules ADD CONSTRAINT pp_candide_rule_no_team CHECK(role<>'candide' OR team_id IS NULL);

-- Existing role helpers already require active=true; no privileges derived from editable metadata.
CREATE POLICY pp_session_candide_read ON public.sessions FOR SELECT TO authenticated USING ((SELECT public.get_my_role())='candide');
CREATE POLICY pp_team_candide_read ON public.teams FOR SELECT TO authenticated USING ((SELECT public.get_my_role())='candide');
CREATE POLICY pp_paradoxes_candide_read ON public.paradoxes FOR SELECT TO authenticated USING ((SELECT public.get_my_role())='candide');
-- Read what teams can consult, not GM-only notes or private administration/audit.
CREATE POLICY pp_observations_candide_read ON public.observations FOR SELECT TO authenticated USING (
 (SELECT public.get_my_role())='candide'
 AND (team_id IS NOT NULL OR content LIKE '[SYS_CONFIG]%' OR content LIKE '[ANNONCE]%')
);
-- No new write grants or INSERT/UPDATE/DELETE policies for Candides.

CREATE OR REPLACE FUNCTION public.pp_bind_candide_account(p_user_id uuid,p_email text,p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_email IS NULL OR length(p_email)>254 OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Paramètres invalides'; END IF;
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=p_user_id AND lower(email::text)=lower(p_email)) THEN RAISE EXCEPTION 'Compte Auth incohérent'; END IF;
 IF EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id) THEN RAISE EXCEPTION 'Un compte existant ne peut être converti'; END IF;
 IF EXISTS (SELECT 1 FROM public.user_access_rules WHERE lower(email)=lower(p_email)) THEN RAISE EXCEPTION 'Accès déjà attribué'; END IF;
 INSERT INTO public.profiles(id,role,display_name,team_id,active) VALUES(p_user_id,'candide',btrim(p_name),NULL,true);
 INSERT INTO public.user_access_rules(email,role,team_id,active,updated_at) VALUES(lower(p_email),'candide',NULL,true,now());
END $$;

CREATE OR REPLACE FUNCTION public.pp_set_candide_access(p_user_id uuid,p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_email text;
BEGIN
 IF p_active IS NULL THEN RAISE EXCEPTION 'Statut invalide'; END IF;
 SELECT u.email INTO v_email FROM public.profiles p JOIN auth.users u ON p.id=u.id
 WHERE p.id=p_user_id AND p.role='candide' AND p.team_id IS NULL FOR UPDATE OF p;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Compte Candide introuvable'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.user_access_rules WHERE lower(email)=lower(v_email) AND role='candide' AND team_id IS NULL) THEN RAISE EXCEPTION 'Règle Candide absente'; END IF;
 UPDATE public.profiles SET active=p_active WHERE id=p_user_id AND role='candide' AND team_id IS NULL;
 UPDATE public.user_access_rules SET active=p_active, updated_at=now() WHERE lower(email)=lower(v_email) AND role='candide' AND team_id IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.pp_bind_candide_account(uuid,text,text),public.pp_set_candide_access(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pp_bind_candide_account(uuid,text,text),public.pp_set_candide_access(uuid,boolean) TO service_role;

-- The GM may edit their own display name, never role, email or profile assignment.
CREATE OR REPLACE FUNCTION public.pp_update_own_gm_name(p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.is_gm() OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Réservé au Maître du Jeu'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Nom invalide'; END IF;
 UPDATE public.profiles SET display_name=btrim(p_name) WHERE id=auth.uid() AND role='gm' AND active;
END $$;
REVOKE ALL ON FUNCTION public.pp_update_own_gm_name(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_update_own_gm_name(text) TO authenticated;
COMMIT;
