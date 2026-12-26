-- Optional follow-on migration. Apply only after the actual generic-decisions.sql and generic-notifications.sql.
-- Source table must guarantee authorization, committed decisions, and idempotent terminal transitions.
BEGIN;
CREATE FUNCTION pp_notification_private.capture_generic_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.status='pending' THEN
     PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_received',auth.uid(),true);
   END IF;
 ELSIF OLD.status='pending' AND NEW.status IS DISTINCT FROM OLD.status THEN
   IF NEW.status='accepted' THEN
     PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_validated',auth.uid());
   ELSIF NEW.status='rejected' THEN
     PERFORM pp_notification_private.emit(NEW.session_id,NEW.team_id,'decision','arbitrage_rejected',auth.uid());
   END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pp_notification_private.capture_generic_decision() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pp_notification_generic_decision AFTER INSERT OR UPDATE OF status ON public.pp_generic_decisions
 FOR EACH ROW EXECUTE FUNCTION pp_notification_private.capture_generic_decision();
COMMIT;
