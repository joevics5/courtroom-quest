/*
  # Custom cases: Pro only, 5 a month

  Building your own case is a Pro feature with a monthly limit (default 5, one UTC calendar month).
  The cost is in generating a case with the AI, so the limit sits on STARTING a draft, and the database also
  refuses to SAVE a custom case over the limit. Like the other credit rules, nothing applies while
  app_flags.credits_enforced is off, and admins are never limited.

    custom_case_monthly_limit()      5. Change it here.
    custom_case_drafts               one row per draft started (the AI case builder's first stage)
    start_custom_case_draft()        called by the generate-case function before any AI is spent: checks the plan,
                                     counts the draft, returns {ok} or {ok:false, error:'pro_required'|'limit_reached'}
    claim_custom_case_analysis()     the second AI stage must belong to a draft started in the last 6 hours (up to
                                     3 tries per draft), so the first stage can't be skipped
    refund_custom_case_draft(id)     gives the draft back when the AI failed. Server only (service role): a player
                                     must not be able to refund their own drafts.
    my_custom_case_status()          what the app shows: allowed, how many used and left this month
    cases_custom_limit (trigger)     blocks inserting a non-preset case for a non-Pro player or over the limit

  A month's use is the larger of "drafts started" and "custom cases saved", so a draft that is then saved counts once.
*/

CREATE OR REPLACE FUNCTION public.custom_case_monthly_limit() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 5 $$;

CREATE TABLE IF NOT EXISTS public.custom_case_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  analysis_calls integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS custom_case_drafts_user_time ON public.custom_case_drafts (user_id, created_at DESC);
ALTER TABLE public.custom_case_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.custom_case_drafts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public._custom_month_start()
RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc'
$$;

-- Used this month: the larger of drafts started and custom cases saved.
CREATE OR REPLACE FUNCTION public._custom_cases_used(p_user uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT greatest(
    (SELECT count(*) FROM public.custom_case_drafts WHERE user_id = p_user AND created_at >= public._custom_month_start()),
    (SELECT count(*) FROM public.cases WHERE created_by = p_user AND NOT is_preset AND created_at >= public._custom_month_start())
  )::integer
$$;
REVOKE ALL ON FUNCTION public._custom_cases_used(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_custom_case_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  enforced boolean := public._flag_on('credits_enforced');
  lim integer := public.custom_case_monthly_limit();
  used integer;
  pro boolean;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  IF NOT enforced OR public.is_admin() THEN
    RETURN jsonb_build_object('enforced', false, 'allowed', true, 'pro', true, 'limit', lim, 'used', 0, 'left', lim);
  END IF;
  pro := (public._credit_state(uid)->>'tier') = 'pro';
  used := public._custom_cases_used(uid);
  RETURN jsonb_build_object('enforced', true, 'allowed', pro AND used < lim, 'pro', pro,
    'limit', lim, 'used', used, 'left', greatest(0, lim - used));
END;
$$;
REVOKE ALL ON FUNCTION public.my_custom_case_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_custom_case_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.start_custom_case_draft()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  lim integer := public.custom_case_monthly_limit();
  used integer;
  new_id uuid;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_signed_in'); END IF;
  IF NOT public._flag_on('credits_enforced') OR public.is_admin() THEN
    RETURN jsonb_build_object('ok', true, 'unlimited', true);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('custom_case:' || uid::text));

  IF (public._credit_state(uid)->>'tier') <> 'pro' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pro_required');
  END IF;
  used := public._custom_cases_used(uid);
  IF used >= lim THEN
    RETURN jsonb_build_object('ok', false, 'error', 'limit_reached', 'limit', lim);
  END IF;

  INSERT INTO public.custom_case_drafts (user_id) VALUES (uid) RETURNING id INTO new_id;
  RETURN jsonb_build_object('ok', true, 'draft_id', new_id, 'left', lim - used - 1);
END;
$$;
REVOKE ALL ON FUNCTION public.start_custom_case_draft() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.start_custom_case_draft() TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_custom_case_analysis()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  d record;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_signed_in'); END IF;
  IF NOT public._flag_on('credits_enforced') OR public.is_admin() THEN
    RETURN jsonb_build_object('ok', true, 'unlimited', true);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('custom_case:' || uid::text));

  SELECT * INTO d FROM public.custom_case_drafts
  WHERE user_id = uid AND created_at > now() - interval '6 hours' AND analysis_calls < 3
  ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'no_draft'); END IF;

  UPDATE public.custom_case_drafts SET analysis_calls = analysis_calls + 1 WHERE id = d.id;
  RETURN jsonb_build_object('ok', true, 'draft_id', d.id);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_custom_case_analysis() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_custom_case_analysis() TO authenticated;

-- The AI failed before giving the player anything: give the draft back. Server only.
CREATE OR REPLACE FUNCTION public.refund_custom_case_draft(p_draft_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.custom_case_drafts WHERE id = p_draft_id AND analysis_calls = 0
$$;
REVOKE ALL ON FUNCTION public.refund_custom_case_draft(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_custom_case_draft(uuid) TO service_role;

-- Saving: the last line of defence, whatever the app or the function does.
CREATE OR REPLACE FUNCTION public.enforce_custom_case_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  -- No signed-in player (the service role, a migration) or a preset: not a player saving their own case.
  IF NEW.is_preset OR uid IS NULL THEN RETURN NEW; END IF;
  IF NOT public._flag_on('credits_enforced') OR public.is_admin() THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('custom_case:' || uid::text));

  IF (public._credit_state(uid)->>'tier') <> 'pro' THEN
    RAISE EXCEPTION 'custom_case_pro_only' USING HINT = 'Building your own cases is a Pro feature.';
  END IF;
  IF (SELECT count(*) FROM public.cases
      WHERE created_by = uid AND NOT is_preset AND created_at >= public._custom_month_start()) >= public.custom_case_monthly_limit() THEN
    RAISE EXCEPTION 'custom_case_limit' USING HINT = 'You have used this month''s custom cases.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cases_custom_limit ON public.cases;
CREATE TRIGGER cases_custom_limit
  BEFORE INSERT ON public.cases
  FOR EACH ROW EXECUTE FUNCTION public.enforce_custom_case_limit();
