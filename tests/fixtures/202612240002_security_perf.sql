-- Validation only until user approves the production release.
-- Index foreign keys and common ordered/filter queries.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
CREATE INDEX IF NOT EXISTS pp_sessions_scenario_idx ON public.sessions(scenario_id);
CREATE INDEX IF NOT EXISTS pp_sessions_creator_idx ON public.sessions(created_by);
CREATE INDEX IF NOT EXISTS pp_sessions_created_idx ON public.sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS pp_teams_session_name_idx ON public.teams(session_id,name);
CREATE INDEX IF NOT EXISTS pp_members_user_idx ON public.team_members(user_id);
CREATE INDEX IF NOT EXISTS pp_paradoxes_session_team_seq_idx ON public.paradoxes(session_id,team_id,sequence_order);
CREATE INDEX IF NOT EXISTS pp_paradoxes_team_idx ON public.paradoxes(team_id);
CREATE INDEX IF NOT EXISTS pp_observations_session_created_idx ON public.observations(session_id,created_at DESC);
CREATE INDEX IF NOT EXISTS pp_observations_team_idx ON public.observations(team_id);
CREATE INDEX IF NOT EXISTS pp_observations_author_idx ON public.observations(author_id);
CREATE INDEX IF NOT EXISTS pp_access_team_idx ON public.user_access_rules(team_id);
CREATE INDEX IF NOT EXISTS pp_access_email_lower_idx ON public.user_access_rules(lower(email));
CREATE INDEX IF NOT EXISTS pp_audit_created_idx ON public.audit_logs(created_at DESC);
-- Cache request-constant auth/role checks within a statement, preserving original predicates.
ALTER POLICY pp_profile_read ON public.profiles USING(id=(SELECT auth.uid()) OR (SELECT public.is_gm()));
ALTER POLICY pp_scenario_gm ON public.scenarios USING((SELECT public.is_gm())) WITH CHECK((SELECT public.is_gm()));
ALTER POLICY pp_session_gm ON public.sessions USING((SELECT public.is_gm())) WITH CHECK((SELECT public.is_gm()));
ALTER POLICY pp_session_team_read ON public.sessions USING(id=(SELECT public.pp_my_session_id()));
ALTER POLICY pp_teams_gm ON public.teams USING((SELECT public.is_gm())) WITH CHECK((SELECT public.is_gm()));
ALTER POLICY pp_team_read ON public.teams USING(id=(SELECT public.pp_my_team_id()));
ALTER POLICY pp_members_read ON public.team_members USING((SELECT public.is_gm()) OR (user_id=(SELECT auth.uid()) AND team_id=(SELECT public.pp_my_team_id())));
ALTER POLICY pp_paradoxes_gm ON public.paradoxes USING((SELECT public.is_gm())) WITH CHECK((SELECT public.is_gm()));
ALTER POLICY pp_paradoxes_team_read ON public.paradoxes USING(team_id=(SELECT public.pp_my_team_id()) AND session_id=(SELECT public.pp_my_session_id()));
ALTER POLICY pp_observations_gm ON public.observations USING((SELECT public.is_gm())) WITH CHECK((SELECT public.is_gm()));
ALTER POLICY pp_observations_team_read ON public.observations USING(session_id=(SELECT public.pp_my_session_id()) AND (team_id=(SELECT public.pp_my_team_id()) OR (team_id IS NULL AND (content LIKE '[SYS_CONFIG]%' OR content LIKE '[ANNONCE]%'))));
ALTER POLICY pp_observations_team_submit ON public.observations WITH CHECK(author_id=(SELECT auth.uid()) AND team_id=(SELECT public.pp_my_team_id()) AND session_id=(SELECT public.pp_my_session_id()) AND category='note' AND content LIKE '[ARBITRAGE%' AND public.pp_can_submit_arbitrage(session_id));
ALTER POLICY pp_audit_gm_read ON public.audit_logs USING((SELECT public.is_gm()));
ALTER POLICY pp_access_read ON public.user_access_rules USING((SELECT public.is_gm()) OR lower(email)=lower((SELECT auth.jwt())->>'email'));
COMMIT;
