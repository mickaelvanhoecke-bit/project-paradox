-- Additive, no backfill: new events only. Apply to validation first.
-- Internal writer is inaccessible to client roles; only source-table triggers invoke it.
BEGIN;
CREATE SCHEMA IF NOT EXISTS pp_notification_private;
REVOKE ALL ON SCHEMA pp_notification_private FROM PUBLIC, anon, authenticated;
CREATE TABLE public.pp_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text NOT NULL CHECK (recipient_role IN ('gm','candide','team')),
  recipient_team_id uuid REFERENCES public.teams(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('crise','message','phase','decision')),
  event_code text NOT NULL CHECK(event_code IN ('crisis_open','message_received','phase_1','phase_2','phase_3','phase_4','arbitrage_received','arbitrage_validated','arbitrage_supplement')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_read boolean NOT NULL DEFAULT false,
  dismissed boolean NOT NULL DEFAULT false,
  UNIQUE(event_id,recipient_id),
  CHECK ((recipient_role='team')=(recipient_team_id IS NOT NULL))
);
ALTER TABLE public.pp_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pp_notifications FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pp_notifications TO authenticated;
GRANT UPDATE(is_read,dismissed) ON public.pp_notifications TO authenticated;
CREATE INDEX pp_notifications_recipient_session_idx ON public.pp_notifications(recipient_id,session_id,created_at DESC,id DESC);
CREATE INDEX pp_notifications_session_idx ON public.pp_notifications(session_id);
CREATE INDEX pp_notifications_team_idx ON public.pp_notifications(team_id);
CREATE INDEX pp_notifications_recipient_team_idx ON public.pp_notifications(recipient_team_id);

-- Same role and current active team as event-time assignment. No historical disclosure on reassignment.
CREATE POLICY pp_notifications_read ON public.pp_notifications FOR SELECT TO authenticated USING (
 recipient_id=(SELECT auth.uid()) AND recipient_role=(SELECT public.get_my_role())
 AND (recipient_role IN ('gm','candide') OR (
 recipient_team_id=(SELECT public.pp_my_team_id()) AND session_id=(SELECT public.pp_my_session_id())
 AND (team_id IS NULL OR team_id=recipient_team_id)))
);
CREATE POLICY pp_notifications_update ON public.pp_notifications FOR UPDATE TO authenticated USING (
 recipient_id=(SELECT auth.uid()) AND recipient_role=(SELECT public.get_my_role())
 AND (recipient_role IN ('gm','candide') OR (
 recipient_team_id=(SELECT public.pp_my_team_id()) AND session_id=(SELECT public.pp_my_session_id())
 AND (team_id IS NULL OR team_id=recipient_team_id)))
) WITH CHECK (
 recipient_id=(SELECT auth.uid()) AND recipient_role=(SELECT public.get_my_role())
 AND (recipient_role IN ('gm','candide') OR (
 recipient_team_id=(SELECT public.pp_my_team_id()) AND session_id=(SELECT public.pp_my_session_id())
 AND (team_id IS NULL OR team_id=recipient_team_id)))
);

CREATE FUNCTION pp_notification_private.emit(p_session uuid,p_team uuid,p_kind text,p_code text,p_actor uuid,p_only_staff boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_event uuid:=gen_random_uuid();
BEGIN
 IF p_session IS NULL OR (p_team IS NOT NULL AND NOT EXISTS
   (SELECT 1 FROM public.teams t WHERE t.id=p_team AND t.session_id=p_session)) THEN RETURN; END IF;
 INSERT INTO public.pp_notifications(event_id,recipient_id,recipient_role,recipient_team_id,session_id,team_id,kind,event_code)
 SELECT v_event,p.id,p.role,CASE WHEN p.role='team' THEN p.team_id END,p_session,p_team,p_kind,p_code
 FROM public.profiles p
 JOIN auth.users u ON u.id=p.id
 LEFT JOIN public.teams t ON p.team_id=t.id
 WHERE p.active IS TRUE AND p.id IS DISTINCT FROM p_actor
 AND NOT EXISTS (SELECT 1 FROM public.user_access_rules r WHERE lower(r.email)=lower(u.email) AND NOT r.active)
 AND (p.role IN ('gm','candide') OR (NOT p_only_staff AND p.role='team' AND t.session_id=p_session AND (p_team IS NULL OR p_team=t.id)));
END;
$$;
REVOKE ALL ON FUNCTION pp_notification_private.emit(uuid,uuid,text,text,uuid,boolean) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION pp_notification_private.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_session uuid; v_actor uuid;
BEGIN
 IF TG_TABLE_NAME='sessions' THEN
   IF NEW.current_phase IS DISTINCT FROM OLD.current_phase AND NEW.current_phase BETWEEN 1 AND 4 THEN
     PERFORM pp_notification_private.emit(NEW.id,NULL,'phase','phase_'||NEW.current_phase,auth.uid());
   END IF;
 ELSIF TG_TABLE_NAME='paradoxes' THEN
   IF NEW.status='open' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
      PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'crise','crisis_open',auth.uid());
   END IF;
 ELSIF TG_TABLE_NAME='team_messages' THEN
   SELECT session_id INTO v_session FROM public.teams WHERE id=NEW.team_id;
   PERFORM pp_notification_private.emit(v_session,NEW.team_id,'message','message_received',NEW.author_id);
 ELSIF TG_TABLE_NAME='observations' THEN
   IF NEW.team_id IS NOT NULL AND NEW.category='note' THEN
     IF NEW.content ~ '^\[ARBITRAGE(\s|\])' AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=NEW.author_id AND p.active AND p.role='team' AND p.team_id=NEW.team_id) THEN
       PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_received',NEW.author_id,true);
     ELSIF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=NEW.author_id AND p.active AND p.role='gm') THEN
       IF NEW.content LIKE '[FEEDBACK GM • VALIDÉ]%' THEN
         PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_validated',NEW.author_id);
       ELSIF NEW.content LIKE '[FEEDBACK GM • COMPLÉMENT]%' THEN
         PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_supplement',NEW.author_id);
       END IF;
     END IF;
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION pp_notification_private.capture() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pp_notification_phase AFTER UPDATE OF current_phase ON public.sessions FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture();
CREATE TRIGGER pp_notification_crisis AFTER INSERT OR UPDATE OF status ON public.paradoxes FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture();
CREATE TRIGGER pp_notification_message AFTER INSERT ON public.team_messages FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture();
CREATE TRIGGER pp_notification_decision AFTER INSERT ON public.observations FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture();
-- Supabase's Postgres Changes publication (PGlite fixture creates publication explicitly).
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') AND NOT EXISTS (
   SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='pp_notifications'
 ) THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.pp_notifications; END IF;
END $$;
COMMIT;
