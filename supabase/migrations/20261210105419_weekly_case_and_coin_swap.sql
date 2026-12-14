/*
  # Free Case of the Week and swapping coins for credits (as deployed)

  This file mirrors what is already applied on the live database (migration 20261210105419, weekly_case_and_coin_swap),
  so the repo matches it. Every statement is CREATE OR REPLACE, so running it again changes nothing.

    current_case_of_the_week()  the weekly pick, worked out by the database (same case for everyone, guests included)
    locked_case_ids()           the hard / famous cases that are locked for this player (the weekly case is never in it)
    swap_coins_for_credit()     150 coins -> 1 bonus credit in one step, at most 2 a day; accounts only (not guests)
    my_credit_status()          also reports coins, swap_cost and swaps_left_today
    start_trial()               skips the hard / famous lock for the weekly case only; it still costs credits
*/

CREATE OR REPLACE FUNCTION public.current_case_of_the_week()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM (
    SELECT id,
           row_number() OVER (ORDER BY created_at, id) - 1 AS n,
           count(*) OVER () AS total
    FROM public.cases
    WHERE is_preset AND COALESCE(status, 'published') <> 'draft'
  ) c
  WHERE c.n = (floor(extract(epoch FROM now()) / 604800))::bigint % c.total
$$;
REVOKE ALL ON FUNCTION public.current_case_of_the_week() FROM public;
GRANT EXECUTE ON FUNCTION public.current_case_of_the_week() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.locked_case_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT public._flag_on('credits_enforced') AS enforced,
           CASE WHEN auth.uid() IS NULL THEN 'free' ELSE public._credit_state(auth.uid())->>'tier' END AS tier,
           public.current_case_of_the_week() AS weekly
  )
  SELECT c.id
  FROM public.cases c, me
  WHERE me.enforced AND me.tier <> 'pro'
    AND (COALESCE(c.is_famous, false) OR c.difficulty = 'hard')
    AND c.id IS DISTINCT FROM me.weekly
$$;
REVOKE ALL ON FUNCTION public.locked_case_ids() FROM public;
GRANT EXECUTE ON FUNCTION public.locked_case_ids() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.swap_coins_for_credit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  coins integer;
  swaps integer;
  cost constant integer := 150;
  daily_cap constant integer := 2;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_signed_in'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('credits:' || uid::text));

  IF NOT public._flag_on('credits_enforced') THEN RETURN jsonb_build_object('ok', false, 'error', 'not_available'); END IF;
  IF (public._credit_state(uid)->>'tier') = 'guest' THEN RETURN jsonb_build_object('ok', false, 'error', 'account_required'); END IF;

  SELECT COALESCE(sum(amount), 0) INTO coins FROM public.coin_ledger WHERE user_id = uid;
  IF coins < cost THEN RETURN jsonb_build_object('ok', false, 'error', 'not_enough_coins', 'coins', coins, 'cost', cost); END IF;

  SELECT count(*) INTO swaps FROM public.credit_ledger
  WHERE user_id = uid AND reason = 'coin_swap' AND created_at >= date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
  IF swaps >= daily_cap THEN RETURN jsonb_build_object('ok', false, 'error', 'daily_limit', 'limit', daily_cap); END IF;

  INSERT INTO public.coin_ledger (user_id, amount, reason, note) VALUES (uid, -cost, 'coin_swap', 'traded for 1 trial credit');
  INSERT INTO public.credit_ledger (user_id, reason, bonus_delta, note) VALUES (uid, 'coin_swap', 1, cost || ' coins');
  RETURN jsonb_build_object('ok', true, 'credits_added', 1, 'coins_spent', cost, 'coins_left', coins - cost, 'swaps_left_today', daily_cap - swaps - 1);
END;
$$;
REVOKE ALL ON FUNCTION public.swap_coins_for_credit() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.swap_coins_for_credit() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_credit_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  st jsonb;
  pro boolean;
  coins integer;
  swaps integer;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  st := public._credit_state(uid);
  pro := st->>'tier' = 'pro';
  SELECT COALESCE(sum(amount), 0) INTO coins FROM public.coin_ledger WHERE user_id = uid;
  SELECT count(*) INTO swaps FROM public.credit_ledger
  WHERE user_id = uid AND reason = 'coin_swap' AND created_at >= date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
  RETURN st || jsonb_build_object(
    'enforced', public._flag_on('credits_enforced'),
    'allowed_minutes', CASE WHEN pro THEN jsonb_build_array(5, 10, 20, 30) ELSE jsonb_build_array(5, 10) END,
    'jury_allowed', pro,
    'all_cases_allowed', pro,
    'costs', jsonb_build_object('5', 1, '10', 1.5, '20', 3, '30', 5),
    'coins', coins,
    'swap_cost', 150,
    'swaps_left_today', greatest(0, 2 - swaps)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_credit_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_credit_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.start_trial(p_session_id uuid, p_minutes integer, p_mode text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  s record;
  c record;
  charged record;
  st jsonb;
  tier text;
  cost numeric;
  from_allowance numeric;
  from_bonus numeric;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_signed_in'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('credits:' || uid::text));

  SELECT * INTO s FROM public.case_sessions WHERE id = p_session_id AND user_id = uid;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'session_not_found'); END IF;

  IF NOT public._flag_on('credits_enforced') THEN
    RETURN jsonb_build_object('ok', true, 'charged', 0, 'already_charged', false, 'enforced', false, 'remaining', 0, 'tier', 'free');
  END IF;

  st := public._credit_state(uid);
  tier := st->>'tier';

  SELECT minutes, mode INTO charged FROM public.credit_ledger WHERE session_id = p_session_id AND reason = 'trial_spend';
  IF FOUND THEN
    IF charged.minutes IS NOT NULL AND (charged.minutes <> p_minutes OR charged.mode IS DISTINCT FROM p_mode) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_started', 'minutes', charged.minutes, 'mode', charged.mode, 'tier', tier);
    END IF;
    RETURN jsonb_build_object('ok', true, 'charged', 0, 'already_charged', true, 'remaining', (st->>'remaining')::numeric, 'tier', tier);
  END IF;

  IF p_mode NOT IN ('judge', 'jury') THEN RETURN jsonb_build_object('ok', false, 'error', 'bad_mode'); END IF;
  IF p_minutes NOT IN (5, 10, 20, 30) THEN RETURN jsonb_build_object('ok', false, 'error', 'duration_not_allowed'); END IF;

  IF tier <> 'pro' THEN
    IF p_minutes NOT IN (5, 10) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'duration_locked', 'upgrade_required', true, 'tier', tier);
    END IF;
    IF p_mode = 'jury' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'jury_locked', 'upgrade_required', true, 'tier', tier);
    END IF;
    SELECT difficulty, COALESCE(is_famous, false) AS is_famous INTO c FROM public.cases WHERE id = s.case_id;
    IF FOUND AND (c.is_famous OR c.difficulty = 'hard') AND s.case_id IS DISTINCT FROM public.current_case_of_the_week() THEN
      RETURN jsonb_build_object('ok', false, 'error', 'case_locked', 'upgrade_required', true, 'tier', tier);
    END IF;
  END IF;

  cost := public.credit_cost(p_minutes);
  IF (st->>'remaining')::numeric < cost THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_credits', 'cost', cost,
      'remaining', (st->>'remaining')::numeric, 'resets_at', st->'resets_at', 'tier', tier);
  END IF;

  from_allowance := least(cost, (st->>'allowance_left')::numeric);
  from_bonus := cost - from_allowance;
  INSERT INTO public.credit_ledger (user_id, reason, allowance_used, bonus_delta, session_id, minutes, mode, note)
  VALUES (uid, 'trial_spend', from_allowance, -from_bonus, p_session_id, p_minutes, p_mode, p_mode || ' ' || p_minutes || ' min');

  RETURN jsonb_build_object('ok', true, 'charged', cost, 'already_charged', false,
    'remaining', (st->>'remaining')::numeric - cost, 'tier', tier);
END;
$$;
REVOKE ALL ON FUNCTION public.start_trial(uuid, integer, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.start_trial(uuid, integer, text) TO authenticated;
