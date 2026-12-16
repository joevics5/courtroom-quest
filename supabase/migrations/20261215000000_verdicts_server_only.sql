/*
  # Verdicts are written by the server, not by the browser

  Until now a signed-in player could insert their own `verdicts` row straight from the browser (even a guest), with
  any outcome. The trigger on `verdicts` then credits wins, rank and coins, so a one-line call could farm all three.

  What this does:
  - Removes direct INSERT/UPDATE/DELETE on `verdicts` for players. Only SECURITY DEFINER functions write it now
    (the appeal reopen function already did its own deleting).
  - Adds `submit_verdict(...)`: the only way the game saves a verdict. It checks that
      * the caller is signed in and owns the session,
      * the outcome is one of win / lose / partial and the text and score are sane,
      * a session gets one verdict (a repeat call returns the one already saved, so retries are safe),
      * when the verdict would CREDIT the caller with a win, the trial really took place: at least 6 recorded
        trial events spread over at least 60 seconds, and fewer than 8 trials finished in the last hour,
      * a forfeit can never be a win for the forfeiting player.
  - Stamps every `trial_events` row with the server's clock, so the "spread over 60 seconds" check cannot be faked
    by sending old or future timestamps.

  Limits (be honest about them): the verdict text and outcome still come from the player's own game client, which
  runs the AI jury and judge. These checks stop the one-line exploit and make farming slow, not impossible. Making
  the outcome fully tamper-proof means running the verdict AI on the server; that is a separate, larger change.

  Order: run this migration, then deploy the app straight away. Until the new app is live, the old app's direct
  insert is refused, so a trial that ends in that gap falls back to the neutral 'partial' verdict (the app already
  handles that). The new app calls submit_verdict, which does not exist until this migration has run.
*/

-- 1. Server clock on trial events -------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stamp_trial_event_time()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."timestamp" := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stamp_trial_event_time ON public.trial_events;
CREATE TRIGGER stamp_trial_event_time
  BEFORE INSERT ON public.trial_events
  FOR EACH ROW EXECUTE FUNCTION public.stamp_trial_event_time();

-- 2. The only way to save a verdict -------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_verdict(
  p_session_id uuid,
  p_outcome text,
  p_reasoning text,
  p_evidence_cited text[] DEFAULT '{}',
  p_score integer DEFAULT NULL,
  p_witness_performance jsonb DEFAULT NULL,
  p_missed_opportunities text[] DEFAULT NULL,
  p_forfeit boolean DEFAULT false
)
RETURNS public.verdicts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  s record;
  st jsonb;
  existing public.verdicts%ROWTYPE;
  saved public.verdicts%ROWTYPE;
  caller_role text;
  caller_wins boolean;
  n_events integer;
  first_at timestamptz;
  last_at timestamptz;
  recent_trials integer;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '28000';
  END IF;
  IF p_outcome IS NULL OR p_outcome NOT IN ('win', 'lose', 'partial') THEN
    RAISE EXCEPTION 'bad_outcome' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO s FROM public.case_sessions WHERE id = p_session_id;
  IF NOT FOUND OR s.user_id <> uid THEN
    RAISE EXCEPTION 'session_not_found' USING ERRCODE = '42501';
  END IF;

  -- One verdict per session, even if two calls arrive together.
  PERFORM pg_advisory_xact_lock(hashtext('verdict:' || p_session_id::text));
  SELECT * INTO existing FROM public.verdicts WHERE session_id = p_session_id ORDER BY delivered_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN existing;
  END IF;

  -- Which side the caller is on (same rules as the win-recording trigger).
  st := COALESCE(s.session_state, '{}'::jsonb);
  IF COALESCE((st->>'sameDevicePlay')::boolean, false) THEN
    caller_role := COALESCE(st->>'creatorRole', 'defense');
  ELSIF COALESCE((st->>'isMultiplayer')::boolean, false) THEN
    IF NULLIF(st->>'prosecutionUserId', '')::uuid = uid THEN
      caller_role := 'prosecution';
    ELSIF NULLIF(st->>'defenseUserId', '')::uuid = uid THEN
      caller_role := 'defense';
    END IF;
  ELSE
    caller_role := COALESCE(st->>'playerRole', 'defense');
  END IF;

  -- 'win' = guilty (prosecution wins), 'lose' = not guilty (defense wins), 'partial' = nobody.
  caller_wins := (p_outcome = 'win' AND caller_role = 'prosecution')
              OR (p_outcome = 'lose' AND caller_role = 'defense');

  IF caller_wins THEN
    IF COALESCE(p_forfeit, false) THEN
      RAISE EXCEPTION 'forfeit_cannot_win' USING ERRCODE = '22023';
    END IF;

    SELECT count(*), min("timestamp"), max("timestamp")
      INTO n_events, first_at, last_at
    FROM public.trial_events WHERE session_id = p_session_id;
    IF n_events < 6 OR last_at - first_at < interval '60 seconds' THEN
      RAISE EXCEPTION 'trial_too_short' USING ERRCODE = '22023';
    END IF;

    SELECT count(*) INTO recent_trials
    FROM public.verdicts v
    JOIN public.case_sessions cs ON cs.id = v.session_id
    WHERE cs.user_id = uid AND v.outcome IN ('win', 'lose') AND v.delivered_at > now() - interval '1 hour';
    IF recent_trials >= 8 THEN
      RAISE EXCEPTION 'too_many_trials' USING ERRCODE = '54000';
    END IF;
  END IF;

  INSERT INTO public.verdicts (session_id, outcome, reasoning, evidence_cited, witness_performance, missed_opportunities, score)
  VALUES (
    p_session_id,
    p_outcome,
    left(COALESCE(p_reasoning, ''), 20000),
    COALESCE(p_evidence_cited, '{}'),
    p_witness_performance,
    p_missed_opportunities,
    CASE WHEN p_score IS NULL THEN NULL ELSE LEAST(100, GREATEST(0, p_score)) END
  )
  RETURNING * INTO saved;

  RETURN saved;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_verdict(uuid, text, text, text[], integer, jsonb, text[], boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_verdict(uuid, text, text, text[], integer, jsonb, text[], boolean) TO authenticated;

-- 3. No direct writes to verdicts from the browser ------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can create verdicts for their sessions" ON public.verdicts;
REVOKE INSERT, UPDATE, DELETE ON public.verdicts FROM anon, authenticated;
