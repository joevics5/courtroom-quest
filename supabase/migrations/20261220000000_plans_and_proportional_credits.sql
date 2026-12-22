/*
  # Plans (Pro / Elite) and proportional credits

  One credit is 5 minutes of courtroom time, so a trial costs minutes / 5 credits:
  5 min = 1, 10 min = 2, 20 min = 4, 30 min = 6.

  Allowances (change them in the three small functions below):
    guest   1 credit, once (no renewal). A guest can only start the 5-minute trial.
    free    10 credits a month (calendar month, UTC)
    paid    the free 10 + 50 = 60 credits per billing period, on either paid plan

  Plans: 'pro' ($5.99) and 'elite' ($10.99). Both are "paid" for every lock (longer trials, jury, hard and famous
  cases, custom cases), which stays tier 'pro' internally (the tier means "paid"; the plan says which one).
  They differ in what the plan adds: Pro is everything unlocked (voice input, "Speak Your Case", is free for
  everyone) and Elite adds Live Voice, which is switched on by the
  app_flags row 'live_voice' (off until the feature ships; status.live_voice_available).

  Also: subscriptions.plan accepts 'pro' | 'elite', and apply_paystack_event takes the Elite plan code as well.
*/

CREATE OR REPLACE FUNCTION public.credits_guest() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 1 $$;
CREATE OR REPLACE FUNCTION public.credits_free_monthly() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 10 $$;
CREATE OR REPLACE FUNCTION public.credits_plan_bonus() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 50 $$;

CREATE OR REPLACE FUNCTION public.credit_cost(p_minutes integer)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE p_minutes WHEN 5 THEN 1 WHEN 10 THEN 2 WHEN 15 THEN 3 WHEN 20 THEN 4 WHEN 30 THEN 6 WHEN 60 THEN 12 ELSE NULL END::numeric
$function$;

INSERT INTO public.app_flags (key, enabled) VALUES ('live_voice', false) ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_plan_check CHECK (plan IN ('pro', 'elite'));

CREATE OR REPLACE FUNCTION public._credit_state(p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  anon boolean;
  sub record;
  tier text;
  plan_name text;
  allowance numeric;
  w_start timestamptz;
  w_end timestamptz;
  used numeric;
  bonus numeric;
  left_allowance numeric;
BEGIN
  SELECT COALESCE(is_anonymous, false) INTO anon FROM auth.users WHERE id = p_user;

  SELECT * INTO sub FROM public.subscriptions s
  WHERE s.user_id = p_user AND s.status IN ('active', 'trialing', 'past_due')
    AND (s.current_period_end IS NULL OR s.current_period_end > now());

  IF FOUND THEN
    tier := 'pro';             -- "paid": either plan unlocks everything a free player is locked out of
    plan_name := sub.plan;
    allowance := public.credits_free_monthly() + public.credits_plan_bonus();
    IF sub.current_period_start IS NOT NULL AND sub.current_period_end IS NOT NULL THEN
      w_start := sub.current_period_start;
      w_end := sub.current_period_end;
    ELSE
      w_start := date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
      w_end := w_start + interval '1 month';
    END IF;
  ELSIF COALESCE(anon, false) THEN
    tier := 'guest';
    allowance := public.credits_guest();
    w_start := '-infinity';
    w_end := 'infinity';
  ELSE
    tier := 'free';
    allowance := public.credits_free_monthly();
    w_start := date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
    w_end := w_start + interval '1 month';
  END IF;

  SELECT COALESCE(sum(allowance_used), 0) INTO used
  FROM public.credit_ledger WHERE user_id = p_user AND created_at >= w_start AND created_at < w_end;
  SELECT COALESCE(sum(bonus_delta), 0) INTO bonus FROM public.credit_ledger WHERE user_id = p_user;

  left_allowance := greatest(0, allowance - used);
  RETURN jsonb_build_object(
    'tier', tier,
    'plan', plan_name,
    'live_voice', COALESCE(plan_name = 'elite', false) AND public._flag_on('live_voice'),
    'allowance', allowance,
    'allowance_used', used,
    'allowance_left', left_allowance,
    'bonus', bonus,
    'remaining', left_allowance + bonus,
    'resets_at', CASE WHEN w_end = 'infinity' THEN NULL ELSE w_end END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.my_credit_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  uid uuid := auth.uid();
  st jsonb;
  paid boolean;
  coins integer;
  swaps integer;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  st := public._credit_state(uid);
  paid := st->>'tier' = 'pro';
  SELECT COALESCE(sum(amount), 0) INTO coins FROM public.coin_ledger WHERE user_id = uid;
  SELECT count(*) INTO swaps FROM public.credit_ledger
  WHERE user_id = uid AND reason = 'coin_swap' AND created_at >= date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
  RETURN st || jsonb_build_object(
    'enforced', public._flag_on('credits_enforced'),
    'allowed_minutes', CASE WHEN paid THEN jsonb_build_array(5, 10, 20, 30)
                            WHEN st->>'tier' = 'guest' THEN jsonb_build_array(5)
                            ELSE jsonb_build_array(5, 10) END,
    'jury_allowed', paid,
    'all_cases_allowed', paid,
    'live_voice_available', public._flag_on('live_voice'),
    'costs', jsonb_build_object('5', 1, '10', 2, '20', 4, '30', 6),
    'coins', coins,
    'swap_cost', 150,
    'swaps_left_today', greatest(0, 2 - swaps)
  );
END;
$function$;

-- start_trial: as before, plus a guest may only start the 5-minute trial (their one credit is exactly that).
CREATE OR REPLACE FUNCTION public.start_trial(p_session_id uuid, p_minutes integer, p_mode text, p_device text DEFAULT NULL::text)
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
    IF tier = 'guest' AND p_minutes <> 5 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'duration_locked', 'upgrade_required', true, 'tier', tier);
    END IF;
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

-- apply_paystack_event now knows two plans. The old two-argument version is replaced (same name, one more argument).
DROP FUNCTION IF EXISTS public.apply_paystack_event(jsonb, text);
CREATE OR REPLACE FUNCTION public.apply_paystack_event(p_event jsonb, p_pro_plan_code text, p_elite_plan_code text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  ev text := p_event->>'event';
  d jsonb := COALESCE(p_event->'data', '{}'::jsonb);
  customer_code text := d#>>'{customer,customer_code}';
  email text := d#>>'{customer,email}';
  meta jsonb := CASE WHEN jsonb_typeof(d->'metadata') = 'object' THEN d->'metadata' ELSE '{}'::jsonb END;
  plan_code text := COALESCE(d#>>'{plan,plan_code}', d#>>'{subscription,plan,plan_code}');
  sub_code text := COALESCE(d->>'subscription_code', d#>>'{subscription,subscription_code}');
  v_plan text;
  uid uuid;
  is_pro_charge boolean;
  paid timestamptz;
  pay_id uuid;
  new_end timestamptz;
  pack record;
  pack_ok boolean;
  paid_amount integer;
  paid_currency text;
BEGIN
  IF COALESCE(p_pro_plan_code, '') = '' AND COALESCE(p_elite_plan_code, '') = '' THEN
    RAISE EXCEPTION 'No plan code is configured';
  END IF;

  -- Which of our plans (if any) this payment is for.
  v_plan := CASE
    WHEN plan_code IS NOT NULL AND plan_code = p_pro_plan_code THEN 'pro'
    WHEN plan_code IS NOT NULL AND plan_code = p_elite_plan_code THEN 'elite'
  END;

  IF ev = 'charge.success' THEN
    IF COALESCE(d->>'status', 'success') <> 'success' THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'not successful'); END IF;
    uid := public._paystack_find_user(meta, customer_code, email, sub_code);
    is_pro_charge := v_plan IS NOT NULL;
    paid := COALESCE((d->>'paid_at')::timestamptz, now());

    IF meta->>'purpose' = 'credit_pack' THEN
      paid_amount := COALESCE((d->>'amount')::integer, 0);
      paid_currency := COALESCE(d->>'currency', 'NGN');
      SELECT * INTO pack FROM public.credit_packs WHERE id = meta->>'pack_id' AND active;
      pack_ok := FOUND AND paid_amount >= pack.amount_minor AND paid_currency = pack.currency;

      INSERT INTO public.payments (user_id, provider, provider_payment_id, kind, amount_minor, currency, status, credits_granted, paid_at, raw)
      VALUES (uid, 'paystack', COALESCE(d->>'id', d->>'reference'), 'credit_pack', paid_amount, paid_currency, 'succeeded',
              CASE WHEN pack_ok THEN pack.credits ELSE 0 END, paid,
              jsonb_build_object('reference', d->>'reference', 'pack_id', meta->>'pack_id', 'customer_code', customer_code))
      ON CONFLICT (provider, provider_payment_id) DO NOTHING
      RETURNING id INTO pay_id;

      IF pay_id IS NULL THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'duplicate'); END IF;
      IF NOT pack_ok THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'payment does not match the pack; no credits granted'); END IF;
      IF uid IS NULL THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'payment recorded, player not found'); END IF;
      PERFORM public.grant_bonus_credits(uid, pack.credits, 'credit_pack', pay_id, pack.id);
      RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid, 'credits', pack.credits);
    END IF;

    INSERT INTO public.payments (user_id, provider, provider_payment_id, kind, amount_minor, currency, status, paid_at, period_start, period_end, raw)
    VALUES (uid, 'paystack', COALESCE(d->>'id', d->>'reference'), CASE WHEN is_pro_charge THEN 'subscription' ELSE 'other' END,
            COALESCE((d->>'amount')::integer, 0), COALESCE(d->>'currency', 'NGN'), 'succeeded', paid,
            CASE WHEN is_pro_charge THEN paid END,
            CASE WHEN is_pro_charge THEN paid + public._paystack_interval(d#>>'{plan,interval}') END,
            jsonb_build_object('reference', d->>'reference', 'plan_code', plan_code, 'customer_code', customer_code))
    ON CONFLICT (provider, provider_payment_id) DO NOTHING
    RETURNING id INTO pay_id;

    IF pay_id IS NULL THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'duplicate'); END IF;
    IF NOT is_pro_charge THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'not a subscription plan', 'user_id', uid); END IF;
    IF uid IS NULL THEN RETURN jsonb_build_object('handled', true, 'event', ev, 'note', 'payment recorded, player not found'); END IF;

    new_end := paid + public._paystack_interval(d#>>'{plan,interval}');
    INSERT INTO public.subscriptions (user_id, plan, status, provider, provider_customer_id, current_period_start, current_period_end, cancel_at_period_end)
    VALUES (uid, v_plan, 'active', 'paystack', customer_code, paid, new_end, false)
    ON CONFLICT (user_id) DO UPDATE
      SET plan = EXCLUDED.plan, status = 'active', provider = 'paystack',
          provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, public.subscriptions.provider_customer_id),
          current_period_start = paid, current_period_end = new_end, updated_at = now();
    RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid, 'plan', v_plan, 'pro_until', new_end);

  ELSIF ev = 'subscription.create' THEN
    IF v_plan IS NULL THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'not a subscription plan'); END IF;
    uid := public._paystack_find_user(meta, customer_code, email, sub_code);
    IF uid IS NULL THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'player not found'); END IF;
    INSERT INTO public.subscriptions (user_id, plan, status, provider, provider_customer_id, provider_subscription_id, email_token, current_period_end)
    VALUES (uid, v_plan, 'active', 'paystack', customer_code, sub_code, d->>'email_token', (d->>'next_payment_date')::timestamptz)
    ON CONFLICT (user_id) DO UPDATE
      SET plan = EXCLUDED.plan, provider = 'paystack', provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, public.subscriptions.provider_customer_id),
          provider_subscription_id = EXCLUDED.provider_subscription_id, email_token = EXCLUDED.email_token,
          current_period_end = COALESCE(EXCLUDED.current_period_end, public.subscriptions.current_period_end),
          updated_at = now();
    RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid, 'plan', v_plan);

  ELSIF ev = 'subscription.not_renew' THEN
    uid := public._paystack_find_user(meta, customer_code, email, sub_code);
    IF uid IS NULL THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'player not found'); END IF;
    UPDATE public.subscriptions SET cancel_at_period_end = true, updated_at = now() WHERE user_id = uid AND provider = 'paystack';
    RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid);

  ELSIF ev = 'subscription.disable' THEN
    uid := public._paystack_find_user(meta, customer_code, email, sub_code);
    IF uid IS NULL THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'player not found'); END IF;
    UPDATE public.subscriptions
    SET cancel_at_period_end = true,
        status = CASE WHEN current_period_end IS NULL OR current_period_end <= now() THEN 'canceled' ELSE status END,
        updated_at = now()
    WHERE user_id = uid AND provider = 'paystack';
    RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid);

  ELSIF ev = 'invoice.payment_failed' THEN
    uid := public._paystack_find_user(meta, customer_code, email, sub_code);
    IF uid IS NULL THEN RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'player not found'); END IF;
    UPDATE public.subscriptions SET status = 'past_due', updated_at = now()
    WHERE user_id = uid AND provider = 'paystack' AND status = 'active';
    RETURN jsonb_build_object('handled', true, 'event', ev, 'user_id', uid);

  ELSIF ev = 'refund.processed' THEN
    UPDATE public.payments SET status = 'refunded'
    WHERE provider = 'paystack' AND raw->>'reference' = COALESCE(d->>'transaction_reference', d#>>'{transaction,reference}');
    RETURN jsonb_build_object('handled', true, 'event', ev);
  END IF;

  RETURN jsonb_build_object('handled', false, 'event', ev, 'note', 'ignored');
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_paystack_event(jsonb, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_paystack_event(jsonb, text, text) TO service_role;
