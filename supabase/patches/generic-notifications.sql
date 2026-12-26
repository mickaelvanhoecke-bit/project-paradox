-- Additive candidate migration. Apply after persistent-notifications.sql and generic-engine.sql.
-- No historical backfill; these triggers run in the same transaction as the committed source events.
BEGIN;
ALTER TABLE public.pp_notifications DROP CONSTRAINT pp_notifications_event_code_check;
ALTER TABLE public.pp_notifications ADD CONSTRAINT pp_notifications_event_code_check
 CHECK(event_code IN ('crisis_open','message_received','phase_1','phase_2','phase_3','phase_4',
 'arbitrage_received','arbitrage_validated','arbitrage_supplement','arbitrage_rejected',
 'generic_started','generic_phase_advanced','generic_finished','generic_event_revealed'));

CREATE FUNCTION pp_notification_private.capture_generic() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='pp_generic_runtime' THEN
   IF TG_OP='INSERT' THEN
     IF NEW.status='running' THEN
       PERFORM pp_notification_private.emit(NEW.session_id,NULL,'phase','generic_started',auth.uid());
     END IF;
   ELSE
     IF NEW.phase_index IS DISTINCT FROM OLD.phase_index THEN
       PERFORM pp_notification_private.emit(NEW.session_id,NULL,'phase','generic_phase_advanced',auth.uid());
     END IF;
     IF NEW.status='finished' AND OLD.status IS DISTINCT FROM NEW.status THEN
       PERFORM pp_notification_private.emit(NEW.session_id,NULL,'phase','generic_finished',auth.uid());
     END IF;
   END IF;
 ELSIF TG_TABLE_NAME='pp_generic_released_events' THEN
   -- This table contains public, already-released events only. Never copy titles, descriptions,
   -- private scenario data, GM notes, identifiers derived from the source PDF, or future events.
   PERFORM pp_notification_private.emit(NEW.session_id,NULL,'crise','generic_event_revealed',auth.uid());
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pp_notification_private.capture_generic() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pp_notification_generic_runtime AFTER INSERT OR UPDATE OF phase_index,status
 ON public.pp_generic_runtime FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture_generic();
CREATE TRIGGER pp_notification_generic_event AFTER INSERT ON public.pp_generic_released_events
 FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture_generic();

-- Realtime hints only: client subscribes to INSERT / UPDATE under RLS, never DELETE,
-- refetches an authoritative snapshot, with existing polling as fallback.
-- Never expose private scenario versions or pp_generic_actions in the publication.
DO $$ DECLARE t text; BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
   FOREACH t IN ARRAY ARRAY['pp_generic_runtime','pp_generic_values','pp_generic_released_events'] LOOP
     IF NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=t) THEN
       EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',t);
     END IF;
   END LOOP;
 END IF;
END $$;
COMMIT;
