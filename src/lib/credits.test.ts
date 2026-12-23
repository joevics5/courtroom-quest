import { describe, expect, it } from 'vitest';
import {
  adviceFor, comesBackText, creditCostLabel, creditsLeftLabel, formatCredits, isLocked,
  parseCreditStatus, parseStartTrial, parseSwap, type CreditStatus
} from './credits';

const status = (over: Partial<CreditStatus> = {}): CreditStatus => ({
  enforced: true, tier: 'free', plan: null, live_voice: false, live_voice_available: false, allowance: 10, allowance_used: 8.5, allowance_left: 1.5, bonus: 0, remaining: 1.5, resets_at: null,
  allowed_minutes: [5, 10], jury_allowed: false, all_cases_allowed: false, costs: { '5': 1, '10': 2, '20': 4, '30': 6 }, coins: 0, swap_cost: 150, swaps_left: 2, ...over
});
const NOW = new Date('2026-11-25T12:00:00Z');

describe('parsing what the server sends', () => {
  it('reads a credit status, and refuses nonsense', () => {
    const parsed = parseCreditStatus({ tier: 'pro', allowance: 100, allowance_used: 20, allowance_left: 80, bonus: 2.5, remaining: 82.5,
      resets_at: '2026-12-20T00:00:00Z', allowed_minutes: [5, 10, 20, 30], jury_allowed: true, all_cases_allowed: true, costs: { '5': 1 } });
    expect(parsed?.tier).toBe('pro');
    expect(parsed?.remaining).toBe(82.5);
    expect(parsed?.allowed_minutes).toEqual([5, 10, 20, 30]);
    expect(parseCreditStatus(null)).toBeNull();
    expect(parseCreditStatus({ tier: 'vip' })).toBeNull();
  });

  it('reads numbers that arrive as text', () => {
    expect(parseCreditStatus({ tier: 'free', remaining: '1.50', allowance_left: '1.5' })?.remaining).toBe(1.5);
  });

  it('reads a successful and a refused start', () => {
    expect(parseStartTrial({ ok: true, charged: 1.5, remaining: 0.5, tier: 'free', already_charged: false })).toEqual({ ok: true, charged: 1.5, remaining: 0.5, tier: 'free', already_charged: false });
    const refused = parseStartTrial({ ok: false, error: 'already_started', minutes: 5, mode: 'judge', tier: 'free' });
    expect(refused).toMatchObject({ ok: false, error: 'already_started', minutes: 5, mode: 'judge' });
    expect(parseStartTrial(null)).toEqual({ ok: false, error: 'unavailable' });
  });
});

describe('costs and labels', () => {
  it('formats credits without trailing zeros', () => {
    expect([1, 1.5, 3, 0.5, 2.25].map(formatCredits)).toEqual(['1', '1.5', '3', '0.5', '2.25']);
  });

  it('labels what each length costs', () => {
    expect([5, 10, 20, 30].map(creditCostLabel)).toEqual(['1 credit', '2 credits', '4 credits', '6 credits']);
    expect(creditCostLabel(15)).toBe('');
  });

  it('says what is left for each plan', () => {
    expect(creditsLeftLabel(status())).toBe('1.5 credits left this month');
    expect(creditsLeftLabel(status({ remaining: 1 }))).toBe('1 credit left this month');
    expect(creditsLeftLabel(status({ tier: 'guest', allowance: 1, remaining: 1 }))).toBe('1 of 1 credit left');
    expect(creditsLeftLabel(status({ tier: 'pro', remaining: 74 }))).toBe('74 credits left this month');
    expect(creditsLeftLabel(null)).toBe('');
  });

  it('says when credits come back', () => {
    expect(comesBackText('2026-11-25T12:40:00Z', NOW)).toBe('in 40 minutes');
    expect(comesBackText('2026-11-25T15:00:00Z', NOW)).toBe('in 3 hours');
    expect(comesBackText('2026-11-25T12:01:00Z', NOW)).toBe('in 1 minute');
    expect(comesBackText('2026-11-25T11:00:00Z', NOW)).toBe('soon');
    expect(comesBackText(null, NOW)).toBe('');
  });
});

describe('what a plan may start', () => {
  it('locks the long trials and jury for free and guest, nothing for Pro', () => {
    const free = status();
    expect(isLocked(free, { minutes: 20 })).toBe(true);
    expect(isLocked(free, { minutes: 30 })).toBe(true);
    expect(isLocked(free, { minutes: 10 })).toBe(false);
    expect(isLocked(free, { mode: 'jury' })).toBe(true);
    expect(isLocked(free, { mode: 'judge' })).toBe(false);
    const pro = status({ tier: 'pro', allowed_minutes: [5, 10, 20, 30], jury_allowed: true });
    expect(isLocked(pro, { minutes: 30, mode: 'jury' })).toBe(false);
  });

  it('locks nothing when the plan is not known, so the server decides', () => {
    expect(isLocked(null, { minutes: 30, mode: 'jury' })).toBe(false);
  });

  it('locks and shows nothing while the credit rules are switched off', () => {
    const off = status({ enforced: false });
    expect(isLocked(off, { minutes: 30, mode: 'jury' })).toBe(false);
    expect(creditsLeftLabel(off)).toBe('');
    expect(parseCreditStatus({ tier: 'free', enforced: false })?.enforced).toBe(false);
    expect(parseCreditStatus({ tier: 'free' })?.enforced).toBe(true);
  });
});

describe('what to tell the player when a trial cannot start', () => {
  it('offers the paid plans for a locked length, court or case', () => {
    for (const error of ['duration_locked', 'jury_locked', 'case_locked'] as const) {
      const advice = adviceFor({ ok: false, error, upgrade_required: true, tier: 'free' }, NOW)!;
      expect(advice.canUpgrade).toBe(true);
      expect(advice.needsAccount).toBe(false);
      expect(advice.message).toMatch(/paid plan/);
      expect(advice.message).toMatch(/60 credits/);
    }
  });

  it('asks a guest to make a free account first', () => {
    const advice = adviceFor({ ok: false, error: 'jury_locked', upgrade_required: true, tier: 'guest' }, NOW)!;
    expect(advice.needsAccount).toBe(true);
    expect(advice.canUpgrade).toBe(false);
    const out = adviceFor({ ok: false, error: 'no_credits', tier: 'guest', cost: 1, remaining: 0 }, NOW)!;
    expect(out.needsAccount).toBe(true);
    expect(out.message).toMatch(/10 credits every month/);
  });

  it('tells a guest that the 5 minute trial is the one they can play', () => {
    const advice = adviceFor({ ok: false, error: 'duration_locked', upgrade_required: true, tier: 'guest' }, NOW)!;
    expect(advice.needsAccount).toBe(true);
    expect(advice.message).toMatch(/5 minute trial/);
    expect(advice.message).toMatch(/10 credits a month/);
  });

  it('tells a guest who used their one free game to create an account', () => {
    const advice = adviceFor({ ok: false, error: 'guest_limit', tier: 'guest' }, NOW)!;
    expect(advice.needsAccount).toBe(true);
    expect(advice.canUpgrade).toBe(false);
    expect(advice.message).toMatch(/free guest game/);
  });

  it('tells a free player when credits come back and offers Pro', () => {
    const advice = adviceFor({ ok: false, error: 'no_credits', tier: 'free', cost: 2, remaining: 0.5, resets_at: '2026-11-25T15:00:00Z' }, NOW)!;
    expect(advice.message).toContain('needs 2');
    expect(advice.message).toContain('you have 0.5');
    expect(advice.message).toContain('in 3 hours');
    expect(advice.canUpgrade).toBe(true);
    expect(advice.message).toMatch(/plan for 60 credits a month/);
  });

  it('does not offer a plan to someone who already has one', () => {
    const advice = adviceFor({ ok: false, error: 'no_credits', tier: 'pro', cost: 6, remaining: 2, resets_at: '2026-12-20T00:00:00Z' }, NOW)!;
    expect(advice.canUpgrade).toBe(false);
    expect(advice.message).toMatch(/renew/);
  });

  it('says nothing for a success or for a game that was already charged, and is calm about the rest', () => {
    expect(adviceFor({ ok: true, charged: 1, remaining: 1, tier: 'free', already_charged: false })).toBeNull();
    expect(adviceFor({ ok: false, error: 'already_started', minutes: 5, mode: 'judge' })).toBeNull();
    expect(adviceFor({ ok: false, error: 'unavailable' })!.title).toBe("COULDN'T START");
  });
});

describe('plans', () => {
  it('reads which paid plan the player is on, and whether Live Voice is on', () => {
    const pro = parseCreditStatus({ tier: 'pro', plan: 'pro', live_voice: false, live_voice_available: false });
    expect(pro).toMatchObject({ plan: 'pro', live_voice: false, live_voice_available: false });
    const elite = parseCreditStatus({ tier: 'pro', plan: 'elite', live_voice: true, live_voice_available: true });
    expect(elite).toMatchObject({ plan: 'elite', live_voice: true });
    expect(parseCreditStatus({ tier: 'pro', plan: 'basic' })?.plan).toBeNull();
    expect(parseCreditStatus({ tier: 'free', plan: 'enterprise' })?.plan).toBeNull();
    expect(parseCreditStatus({ tier: 'free' })).toMatchObject({ plan: null, live_voice: false, live_voice_available: false });
  });

  it('charges one credit for every 5 minutes', () => {
    expect([5, 10, 20, 30].map(m => creditCostLabel(m))).toEqual(['1 credit', '2 credits', '4 credits', '6 credits']);
  });
});

describe('coin swap', () => {
  it('reads the coin and swap fields of the status, with safe defaults', () => {
    const full = parseCreditStatus({ tier: 'free', coins: 320, swap_cost: 150, swaps_left_today: 1 });
    expect(full).toMatchObject({ coins: 320, swap_cost: 150, swaps_left: 1 });
    const bare = parseCreditStatus({ tier: 'free' });
    expect(bare).toMatchObject({ coins: 0, swap_cost: 150, swaps_left: 0 });
  });

  it('parses a successful swap', () => {
    expect(parseSwap({ ok: true, credits_added: 1, coins_spent: 150, coins_left: 50, swaps_left_today: 1 }))
      .toEqual({ ok: true, coinsSpent: 150, coinsLeft: 50, swapsLeft: 1 });
  });

  it('parses the refusals and treats anything else as unavailable', () => {
    expect(parseSwap({ ok: false, error: 'daily_limit', limit: 2 })).toMatchObject({ ok: false, error: 'daily_limit' });
    expect(parseSwap({ ok: false, error: 'account_required' })).toMatchObject({ ok: false, error: 'account_required' });
    expect(parseSwap({ ok: false, error: 'not_enough_coins', coins: 40, cost: 150 })).toMatchObject({ ok: false, error: 'not_enough_coins', coins: 40, cost: 150 });
    expect(parseSwap({ ok: false, error: 'weird' })).toEqual({ ok: false, error: 'unavailable' });
    expect(parseSwap(null)).toEqual({ ok: false, error: 'unavailable' });
  });

  it('offers a swap when the player is out of credits, but not for other refusals', () => {
    const out = adviceFor({ ok: false, error: 'no_credits', tier: 'free', cost: 1, remaining: 0 });
    expect(out?.outOfCredits).toBe(true);
    const locked = adviceFor({ ok: false, error: 'case_locked', tier: 'free', upgrade_required: true });
    expect(locked?.outOfCredits).toBeFalsy();
  });
});
