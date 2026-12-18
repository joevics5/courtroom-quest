/*
  # Guests get one game, then need an account (enforced on the server)

  Before: the guest limit (3) lived only in the browser (localStorage), so clearing it, or a fresh guest account,
  reset it, and nothing on the server stopped a guest from playing on. The credit system that could have is
  switched off (credits_enforced = false), and start_trial returns early when it is off.

  Now start_trial checks guests BEFORE that switch. One game = one started trial. A guest is held to
  guest_game_limit() games counted two ways:
    - by account (the guest user id), and
    - by device: the browser sends a long-lived random id in the x-device-id header (see src/lib/deviceId.ts), so a
      new guest account made on the same browser does not get another game.
  Real accounts (and admins) are never limited here.

  Honest limits: a device id lives in the browser, so clearing ALL site data, using a private window or another
  browser starts fresh. Closing that gap needs something outside the browser (a CAPTCHA on guest sign-in, or an IP
  check), which this does not add.
*/

CREATE TABLE IF NOT EXISTS public.guest_games (
  session_id uuid PRIMARY KEY,           -- no foreign key on purpose: deleting a session must not give the game back
  user_id uuid NOT NULL,
  device_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_games_user_idx ON public.guest_games (user_id);
CREATE INDEX IF NOT EXISTS guest_games_device_idx ON public.guest_games (device_id) WHERE device_id IS NOT NULL;
ALTER TABLE public.guest_games ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_games FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.guest_game_limit()
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$ SELECT 1 $$;

-- The device id the browser sent with this request (null when missing or not a UUID).
CREATE OR REPLACE FUNCTION public._request_device_id()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  h text;
  v text;
BEGIN
  BEGIN
    h := current_setting('request.headers', true);
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF h IS NULL OR h = '' THEN RETURN NULL; END IF;
  BEGIN
    v := (h::json) ->> 'x-device-id';
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN lower(v); END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public._request_device_id() FROM PUBLIC, anon, authenticated;

-- What the app asks on start-up so it can show the "create an account" wall before a guest wastes time.
CREATE OR REPLACE FUNCTION public.my_guest_status()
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
  dev text;
  ids uuid[];
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('guest', false, 'limit', lim, 'used', 0, 'blocked', false, 'session_ids', '[]'::jsonb);
  END IF;
  SELECT COALESCE(is_anonymous, false) INTO anon FROM auth.users WHERE id = uid;
  IF NOT COALESCE(anon, false) OR COALESCE((SELECT is_admin FROM public.user_profiles WHERE user_id = uid), false) THEN
    RETURN jsonb_build_object('guest', false, 'limit', lim, 'used', 0, 'blocked', false, 'session_ids', '[]'::jsonb);
  END IF;
  dev := public._request_device_id();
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
REVOKE ALL ON FUNCTION public.my_guest_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_guest_status() TO authenticated;

-- start_trial: same as before, with the guest check added ahead of the credits switch.
CREATE OR REPLACE FUNCTION public.start_trial(p_session_id uuid, p_minutes integer, p_mode text)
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
    dev := public._request_device_id();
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

-- Guests who already started a trial before this existed count as having used their game.
INSERT INTO public.guest_games (session_id, user_id)
SELECT cs.id, cs.user_id
FROM public.case_sessions cs
JOIN auth.users u ON u.id = cs.user_id AND COALESCE(u.is_anonymous, false)
WHERE cs.trial_type IS NOT NULL
ON CONFLICT (session_id) DO NOTHING;
