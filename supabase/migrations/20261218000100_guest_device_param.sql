/*
  # Guest one-game limit: send the device id as a function argument, not an HTTP header

  The first version read the device id from a custom x-device-id request header. A custom header on every database
  call could be refused by the browser's CORS check, which would break the whole app, so the device id is now an
  ordinary argument (p_device) of start_trial and my_guest_status instead. Old app versions that send the original
  arguments still work: p_device defaults to null, so they are limited by account only.
*/

DROP FUNCTION IF EXISTS public.start_trial(uuid, integer, text);
DROP FUNCTION IF EXISTS public.my_guest_status();
DROP FUNCTION IF EXISTS public._request_device_id();

-- A device id is only trusted if it is a UUID.
CREATE OR REPLACE FUNCTION public._clean_device_id(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN lower(p) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public._clean_device_id(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.my_guest_status(p_device text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  lim integer := public.guest_game_limit();
  anon boolean;
  dev text := public._clean_device_id(p_device);
  ids uuid[];
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('guest', false, 'limit', lim, 'used', 0, 'blocked', false, 'session_ids', '[]'::jsonb);
  END IF;
  SELECT COALESCE(is_anonymous, false) INTO anon FROM auth.users WHERE id = uid;
  IF NOT COALESCE(anon, false) OR COALESCE((SELECT is_admin FROM public.user_profiles WHERE user_id = uid), false) THEN
    RETURN jsonb_build_object('guest', false, 'limit', lim, 'used', 0, 'blocked', false, 'session_ids', '[]'::jsonb);
  END IF;
  SELECT COALESCE(array_agg(session_id), '{}') INTO ids
  FROM public.guest_games WHERE user_id = uid OR (dev IS NOT NULL AND device_id = dev);
  RETURN jsonb_build_object(
    'guest', true, 'limit', lim,
    'used', COALESCE(array_length(ids, 1), 0),
    'blocked', COALESCE(array_length(ids, 1), 0) >= lim,
    'session_ids', to_jsonb(ids)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_guest_status(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_guest_status(text) TO authenticated;

CREATE FUNCTION public.start_trial(p_session_id uuid, p_minutes integer, p_mode text, p_device text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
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
  dev text;
  guest_used integer;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_signed_in'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('credits:' || uid::text));

  SELECT * INTO s FROM public.case_sessions WHERE id = p_session_id AND user_id = uid;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'session_not_found'); END IF;

  -- Guests: one game, then an account. Counted by account and by device. Starting the same game again is fine.
  IF COALESCE((SELECT is_anonymous FROM auth.users WHERE id = uid), false)
     AND NOT COALESCE((SELECT is_admin FROM public.user_profiles WHERE user_id = uid), false) THEN
    dev := public._clean_device_id(p_device);
    IF dev IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtext('guestdev:' || dev)); END IF;
    SELECT count(*) INTO guest_used FROM public.guest_games g
    WHERE g.session_id <> p_session_id AND (g.user_id = uid OR (dev IS NOT NULL AND g.device_id = dev));
    IF guest_used >= public.guest_game_limit() THEN
      RETURN jsonb_build_object('ok', false, 'error', 'guest_limit', 'tier', 'guest',
        'used', guest_used, 'limit', public.guest_game_limit());
    END IF;
    INSERT INTO public.guest_games (session_id, user_id, device_id) VALUES (p_session_id, uid, dev)
    ON CONFLICT (session_id) DO NOTHING;
  END IF;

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
$function$;

REVOKE ALL ON FUNCTION public.start_trial(uuid, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_trial(uuid, integer, text, text) TO authenticated;
