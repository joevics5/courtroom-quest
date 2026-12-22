import i18n, { currentLocale } from '../i18n';
import { supabase } from './supabase';
import { getDeviceId } from './deviceId';
import { PAID_CREDITS, FREE_CREDITS } from './plans';
import type { TrialType } from '../types';

/** Trial credits: what each length costs, what a player has left, and what their plan may start.
 *  The server (start_trial) is the authority; this file only reads its answers and mirrors its rules for display. */

/** 'pro' here means "paid": a player on either paid plan has everything a free player is locked out of.
 *  Which paid plan they are on is `plan`. */
export type Tier = 'guest' | 'free' | 'pro';
export type PlanName = 'basic' | 'pro';

export interface CreditStatus {
  /** False while the credit rules are switched off: nothing is charged, locked or shown. */
  enforced: boolean;
  tier: Tier;
  /** The paid plan, or null for a guest or free player. */
  plan: PlanName | null;
  /** Live Voice is switched on for this player (Pro, and the feature has launched). */
  live_voice: boolean;
  /** Live Voice has launched, so the Pro plan can be sold. */
  live_voice_available: boolean;
  allowance: number;
  allowance_used: number;
  allowance_left: number;
  bonus: number;
  remaining: number;
  resets_at: string | null;
  allowed_minutes: number[];
  jury_allowed: boolean;
  all_cases_allowed: boolean;
  costs: Record<string, number>;
  /** Coins the player has, what swapping them for one credit costs, and how many swaps are left today. */
  coins: number;
  swap_cost: number;
  swaps_left: number;
}

export type StartTrialError =
  | 'not_signed_in' | 'session_not_found' | 'bad_mode' | 'duration_not_allowed'
  | 'duration_locked' | 'jury_locked' | 'case_locked' | 'no_credits' | 'already_started' | 'guest_limit' | 'unavailable';

export type StartTrialResult =
  | { ok: true; charged: number; remaining: number; tier: Tier; already_charged: boolean }
  | {
      ok: false;
      error: StartTrialError;
      upgrade_required?: boolean;
      cost?: number;
      remaining?: number;
      resets_at?: string | null;
      tier?: Tier;
      /** For 'already_started': what the game was charged for. */
      minutes?: number;
      mode?: TrialType;
    };

/** Credits a trial of this length costs (the same numbers as the database). */
export const CREDIT_COSTS: Record<number, number> = { 5: 1, 10: 2, 20: 4, 30: 6 };

const isTier = (v: unknown): v is Tier => v === 'guest' || v === 'free' || v === 'pro';
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : fallback);

export function parseCreditStatus(raw: unknown): CreditStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isTier(r.tier)) return null;
  return {
    enforced: r.enforced !== false,
    tier: r.tier,
    plan: r.plan === 'basic' || r.plan === 'pro' ? r.plan : null,
    live_voice: r.live_voice === true,
    live_voice_available: r.live_voice_available === true,
    allowance: num(r.allowance),
    allowance_used: num(r.allowance_used),
    allowance_left: num(r.allowance_left),
    bonus: num(r.bonus),
    remaining: num(r.remaining),
    resets_at: typeof r.resets_at === 'string' ? r.resets_at : null,
    allowed_minutes: Array.isArray(r.allowed_minutes) ? r.allowed_minutes.map(Number).filter(Number.isFinite) : [5, 10],
    jury_allowed: r.jury_allowed === true,
    all_cases_allowed: r.all_cases_allowed === true,
    costs: r.costs && typeof r.costs === 'object' ? (r.costs as Record<string, number>) : { '5': 1, '10': 2, '20': 4, '30': 6 },
    coins: Math.max(0, num(r.coins)),
    swap_cost: num(r.swap_cost, 150) || 150,
    swaps_left: Math.max(0, num(r.swaps_left_today))
  };
}

export function parseStartTrial(raw: unknown): StartTrialResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'unavailable' };
  const r = raw as Record<string, unknown>;
  if (r.ok === true) {
    return {
      ok: true,
      charged: num(r.charged),
      remaining: num(r.remaining),
      tier: isTier(r.tier) ? r.tier : 'free',
      already_charged: r.already_charged === true
    };
  }
  return {
    ok: false,
    error: typeof r.error === 'string' ? (r.error as StartTrialError) : 'unavailable',
    upgrade_required: r.upgrade_required === true,
    cost: r.cost === undefined ? undefined : num(r.cost),
    remaining: r.remaining === undefined ? undefined : num(r.remaining),
    resets_at: typeof r.resets_at === 'string' ? r.resets_at : null,
    tier: isTier(r.tier) ? r.tier : undefined,
    minutes: r.minutes === undefined ? undefined : num(r.minutes),
    mode: r.mode === 'judge' || r.mode === 'jury' ? r.mode : undefined
  };
}

/** 1 -> "1", 1.5 -> "1.5", 0.5 -> "0.5". */
export function formatCredits(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function creditCostLabel(minutes: number): string {
  const cost = CREDIT_COSTS[minutes];
  if (cost === undefined) return '';
  return i18n.t('credits.cost', { count: cost, n: formatCredits(cost) });
}

/** Whether this plan can't start the option. Unknown status (offline) or credits switched off locks nothing: the server decides. */
export function isLocked(status: CreditStatus | null, option: { minutes?: number; mode?: TrialType }): boolean {
  if (!status || !status.enforced) return false;
  if (option.minutes !== undefined && !status.allowed_minutes.includes(option.minutes)) return true;
  if (option.mode === 'jury' && !status.jury_allowed) return true;
  return false;
}

/** "1.5 credits left today", "2 of 3 credits left", "74 credits left this month". */
export function creditsLeftLabel(status: CreditStatus | null): string {
  if (!status || !status.enforced) return '';
  const left = formatCredits(status.remaining);
  const count = status.remaining;
  if (status.tier === 'guest') return i18n.t('credits.leftGuest', { count, left, total: formatCredits(status.allowance + status.bonus) });
  if (status.tier === 'pro') return i18n.t('credits.leftPaid', { count, left });
  return i18n.t('credits.leftFree', { count, left });
}

/** When the allowance comes back, in words: "in 3 hours", "in 40 minutes", "tomorrow". */
export function comesBackText(resetsAt: string | null | undefined, now: Date = new Date()): string {
  if (!resetsAt) return '';
  const ms = new Date(resetsAt).getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return i18n.t('credits.soon');
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return i18n.t('credits.inMinutes', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 36) return i18n.t('credits.inHours', { count: hours });
  return i18n.t('credits.onDate', { date: new Date(resetsAt).toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric' }) });
}

export interface StartTrialAdvice {
  title: string;
  message: string;
  /** Show the Pro upgrade (when the player has an account). */
  canUpgrade: boolean;
  /** A guest has to make a free account first. */
  needsAccount: boolean;
  /** The player ran out of credits, so offer to swap coins for one. */
  outOfCredits?: boolean;
}

/** What to tell the player when a trial could not be started. Null: nothing to show (it worked, or was handled). */
export function adviceFor(result: StartTrialResult, now: Date = new Date()): StartTrialAdvice | null {
  if (result.ok) return null;
  const failure = result as Extract<StartTrialResult, { ok: false }>;
  if (failure.error === 'already_started') return null;
  const guest = failure.tier === 'guest';
  switch (failure.error) {
    case 'duration_locked':
      return {
        title: i18n.t('credits.durationTitle'),
        message: guest ? i18n.t('credits.durationGuestMsg', { free: FREE_CREDITS }) : i18n.t('credits.durationMsg', { credits: PAID_CREDITS }),
        canUpgrade: !guest, needsAccount: guest
      };
    case 'jury_locked':
      return { title: i18n.t('credits.juryTitle'), message: i18n.t('credits.juryMsg', { credits: PAID_CREDITS }), canUpgrade: !guest, needsAccount: guest };
    case 'case_locked':
      return { title: i18n.t('credits.caseTitle'), message: i18n.t('credits.caseMsg', { credits: PAID_CREDITS }), canUpgrade: !guest, needsAccount: guest };
    case 'guest_limit':
      return { title: i18n.t('credits.guestLimitTitle'), message: i18n.t('credits.guestLimitMsg', { credits: FREE_CREDITS }), canUpgrade: false, needsAccount: true };
    case 'no_credits': {
      if (guest) return { title: i18n.t('credits.outTitle'), message: i18n.t('credits.outGuest', { credits: FREE_CREDITS }), canUpgrade: false, needsAccount: true, outOfCredits: true };
      const back = comesBackText(failure.resets_at, now);
      const needs = failure.cost !== undefined ? i18n.t('credits.needs', { cost: creditCostLabel2(failure.cost), have: formatCredits(failure.remaining ?? 0) }) : '';
      return {
        title: i18n.t('credits.outTitle'),
        message: failure.tier === 'pro'
          ? i18n.t('credits.outPaid', { needs, back: back || i18n.t('credits.soon') })
          : i18n.t('credits.outFree', { needs, back: back || i18n.t('credits.nextMonth'), credits: PAID_CREDITS }),
        canUpgrade: failure.tier !== 'pro',
        needsAccount: false,
        outOfCredits: true
      };
    }
    case 'not_signed_in':
      return { title: i18n.t('credits.signInTitle'), message: i18n.t('credits.signInMsg'), canUpgrade: false, needsAccount: false };
    default:
      return { title: i18n.t('credits.cantTitle'), message: i18n.t('credits.cantMsg'), canUpgrade: false, needsAccount: false };
  }
}

export async function fetchCreditStatus(): Promise<CreditStatus | null> {
  const { data, error } = await (supabase as any).rpc('my_credit_status');
  if (error) return null;
  return parseCreditStatus(data);
}

export async function startTrialCharge(sessionId: string, minutes: number, mode: TrialType): Promise<StartTrialResult> {
  // The device id lets the server count a guest's free game by browser too, not only by guest account.
  const device = await getDeviceId();
  const { data, error } = await (supabase as any).rpc('start_trial', { p_session_id: sessionId, p_minutes: minutes, p_mode: mode, p_device: device });
  if (error) return { ok: false, error: 'unavailable' };
  return parseStartTrial(data);
}

export type SwapResult =
  | { ok: true; coinsSpent: number; coinsLeft: number; swapsLeft: number }
  | { ok: false; error: 'not_signed_in' | 'not_available' | 'account_required' | 'daily_limit' | 'not_enough_coins' | 'unavailable'; coins?: number; cost?: number };

export function parseSwap(raw: unknown): SwapResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'unavailable' };
  const r = raw as Record<string, unknown>;
  if (r.ok === true) {
    return { ok: true, coinsSpent: num(r.coins_spent), coinsLeft: num(r.coins_left), swapsLeft: num(r.swaps_left_today) };
  }
  const known = ['not_signed_in', 'not_available', 'account_required', 'daily_limit', 'not_enough_coins'] as const;
  const error = known.find(k => k === r.error) ?? 'unavailable';
  return {
    ok: false,
    error,
    coins: r.coins === undefined ? undefined : num(r.coins),
    cost: r.cost === undefined ? undefined : num(r.cost)
  };
}

/** Swaps the coin price of one credit for a credit, on the server (one step, at most 2 a day). */
export async function swapCoinsForCredit(): Promise<SwapResult> {
  const { data, error } = await (supabase as any).rpc('swap_coins_for_credit');
  if (error) return { ok: false, error: 'unavailable' };
  return parseSwap(data);
}

export type CheckoutResult =
  | { url: string }
  | { error: 'account_required' | 'already_pro' | 'not_ready' | 'failed' };

/** Asks the server for a Paystack checkout page for the Pro plan. */
export async function startCheckout(plan: PlanName): Promise<CheckoutResult> {
  const { data, error } = await supabase.functions.invoke('paystack-checkout', { body: { plan } });
  if (!error && data && typeof data.url === 'string') return { url: data.url };
  // A non-2xx reply carries the reason in its body.
  let reason: string | undefined = data && typeof data.error === 'string' ? data.error : undefined;
  const response = (error as { context?: Response } | null)?.context;
  if (!reason && response && typeof response.json === 'function') {
    try { reason = (await response.json())?.error; } catch { /* no readable body */ }
  }
  if (reason === 'account_required') return { error: 'account_required' };
  if (reason === 'already_pro' || reason === 'already_subscribed') return { error: 'already_pro' };
  if (reason === 'Payments are not set up yet.') return { error: 'not_ready' };
  return { error: 'failed' };
}

/** Pro players: Paystack's page for the card and cancelling. */
export async function openManageSubscription(): Promise<string | null> {
  const { data } = await supabase.functions.invoke('paystack-manage', { body: {} });
  return data && typeof data.url === 'string' ? data.url : null;
}

/** "1.5 credits", used inside a sentence. */
function creditCostLabel2(cost: number): string {
  return i18n.t('credits.cost', { count: cost, n: formatCredits(cost) });
}
