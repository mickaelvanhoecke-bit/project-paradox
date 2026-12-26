-- Candidate SQL patch. Test in isolation; apply before deploying frontend.
-- Existing observations are retained. The association is explicit for new validations.
BEGIN;
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS timer_remaining_seconds integer NOT NULL DEFAULT 900 CHECK(timer_remaining_seconds BETWEEN 0 AND 86400);
ALTER TABLE public.observations ADD COLUMN IF NOT EXISTS validated_arbitrage_id uuid REFERENCES public.observations(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pp_one_validation_per_arbitrage ON public.observations(validated_arbitrage_id) WHERE validated_arbitrage_id IS NOT NULL;
-- Team users must never set the validation association. Existing rules otherwise unchanged.
ALTER POLICY pp_observations_team_submit ON public.observations WITH CHECK (
  author_id=(SELECT auth.uid()) AND team_id=(SELECT public.pp_my_team_id())
  AND session_id=(SELECT public.pp_my_session_id()) AND category='note'
  AND content LIKE '[ARBITRAGE%' AND validated_arbitrage_id IS NULL
  AND public.pp_can_submit_arbitrage(session_id)
);
CREATE OR REPLACE FUNCTION public.pp_review_arbitrage(
  p_arbitrage uuid,p_session uuid,p_team uuid,p_validate boolean,p_message text,
  p_budget numeric,p_carbon numeric,p_cannib numeric,p_close boolean,p_request uuid
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a public.observations%ROWTYPE; oldfb public.observations%ROWTYPE; crisis text; crisis_ids uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_gm() THEN RAISE EXCEPTION 'Réservé au Maître du Jeu' USING ERRCODE='42501'; END IF;
  IF p_request IS NULL OR p_validate IS NULL OR p_close IS NULL OR p_message IS NULL OR length(btrim(p_message)) NOT BETWEEN 1 AND 4000
    OR p_budget IS NULL OR p_carbon IS NULL OR p_cannib IS NULL
    OR abs(p_budget)>100000000 OR abs(p_carbon)>100 OR abs(p_cannib)>100 THEN
    RAISE EXCEPTION 'Paramètres de validation invalides';
  END IF;
  SELECT * INTO a FROM public.observations WHERE id=p_arbitrage AND session_id=p_session AND team_id=p_team AND content LIKE '[ARBITRAGE%' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Arbitrage introuvable pour cette équipe et promotion'; END IF;
  SELECT * INTO oldfb FROM public.observations WHERE id=p_request;
  IF FOUND THEN
    IF oldfb.session_id=p_session AND oldfb.team_id=p_team AND right(oldfb.content,length(p_arbitrage::text)+6)='(Réf:'||p_arbitrage::text||')'
       AND ((p_validate AND oldfb.validated_arbitrage_id=p_arbitrage) OR (NOT p_validate AND oldfb.content LIKE '[FEEDBACK GM • COMPLÉMENT]%')) THEN RETURN 'already_recorded'; END IF;
    RAISE EXCEPTION 'Identifiant de requête déjà utilisé';
  END IF;
  -- New links never fall back to a short prefix. A truly ambiguous legacy link
  -- must be reconciled manually rather than risk a second debit.
  IF EXISTS(SELECT 1 FROM public.observations f WHERE f.session_id=p_session AND f.team_id=p_team
     AND f.content LIKE '[FEEDBACK GM • VALIDÉ]%' AND
     (f.validated_arbitrage_id=p_arbitrage OR right(f.content,42)='(Réf:'||p_arbitrage::text||')')) THEN RETURN 'already_validated'; END IF;
  IF EXISTS(SELECT 1 FROM public.observations f WHERE f.session_id=p_session AND f.team_id=p_team
     AND f.validated_arbitrage_id IS NULL AND f.content LIKE '[FEEDBACK GM • VALIDÉ]%'
     AND right(f.content,14)='(Réf:'||left(p_arbitrage::text,8)||')') THEN
     IF (SELECT count(*) FROM public.observations o WHERE o.session_id=p_session AND o.team_id=p_team AND o.content LIKE '[ARBITRAGE%' AND left(o.id::text,8)=left(p_arbitrage::text,8))>1 THEN
       RAISE EXCEPTION 'Référence historique ambiguë : contrôler les impacts avant toute validation';
     END IF;
     RETURN 'already_validated';
  END IF;
  IF p_validate THEN
    -- Lock and calculate from the current row in the database, never from a browser snapshot.
    UPDATE public.teams SET budget_current=greatest(0,budget_current+p_budget),
      carbon_score=greatest(0,least(100,round(carbon_score+p_carbon,1))),
      cannibalization_rate=greatest(0,least(100,round(cannibalization_rate+p_cannib,1)))
      WHERE id=p_team AND session_id=p_session;
    IF NOT FOUND THEN RAISE EXCEPTION 'Équipe introuvable'; END IF;
    IF p_close THEN
      crisis := substring(a.content from '\(Crise\s*:\s*([^)]+)\)$');
      IF crisis IS NOT NULL THEN
        SELECT array_agg(id) INTO crisis_ids FROM public.paradoxes WHERE session_id=p_session AND team_id=p_team AND status='open' AND lower(btrim(title))=lower(btrim(crisis));
        IF cardinality(crisis_ids)>1 THEN RAISE EXCEPTION 'Plusieurs crises de même titre : choisissez une crise distincte'; END IF;
        IF cardinality(crisis_ids)=1 THEN UPDATE public.paradoxes SET status='resolved',resolved_at=now() WHERE id=crisis_ids[1] AND status='open'; END IF;
      END IF;
    END IF;
  END IF;
  INSERT INTO public.observations(id,session_id,team_id,author_id,category,content,validated_arbitrage_id)
   VALUES(p_request,p_session,p_team,auth.uid(),'note',
       CASE WHEN p_validate THEN '[FEEDBACK GM • VALIDÉ] ' ELSE '[FEEDBACK GM • COMPLÉMENT] ' END || btrim(p_message) || ' (Réf:' || p_arbitrage::text || ')',
       CASE WHEN p_validate THEN p_arbitrage ELSE NULL END);
  RETURN 'recorded';
END $$;
REVOKE ALL ON FUNCTION public.pp_review_arbitrage(uuid,uuid,uuid,boolean,text,numeric,numeric,numeric,boolean,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pp_review_arbitrage(uuid,uuid,uuid,boolean,text,numeric,numeric,numeric,boolean,uuid) TO authenticated;
COMMIT;
