import i18n from '../i18n';
import { supabase } from './supabase';
import type { StartTrialAdvice } from './credits';

/** What the player may do with custom cases this month (Pro only, a monthly limit). */
export interface CustomCaseStatus {
  /** False while credits are switched off or for admins: no limits apply. */
  enforced: boolean;
  /** May start a new custom case right now. */
  allowed: boolean;
  pro: boolean;
  limit: number;
  used: number;
  left: number;
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function parseCustomCaseStatus(raw: unknown): CustomCaseStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    enforced: r.enforced === true,
    allowed: r.allowed !== false,
    pro: r.pro !== false,
    limit: num(r.limit, 5),
    used: num(r.used),
    left: Math.max(0, num(r.left))
  };
}

export async function fetchCustomCaseStatus(): Promise<CustomCaseStatus | null> {
  const { data, error } = await (supabase as any).rpc('my_custom_case_status');
  if (error) return null;
  return parseCustomCaseStatus(data);
}

/** The database refuses a save with these messages (see the custom_case_limit migration). */
export function customCaseSaveError(message: string): 'pro_required' | 'limit_reached' | null {
  if (message.includes('custom_case_pro_only')) return 'pro_required';
  if (message.includes('custom_case_limit')) return 'limit_reached';
  return null;
}

/**
 * What to tell the player when they press "create custom case", or null when they may go ahead.
 * A guest never may (they need an account first, then Pro). Everyone else is decided by the server's
 * status (which also covers admins and the credits-off switch). If the status can't be read, let them
 * in: the database still refuses a save that isn't allowed.
 */
export async function customCaseAdvice(isGuest: boolean): Promise<StartTrialAdvice | null> {
  if (isGuest) {
    return { title: i18n.t('creator.proOnlyTitle'), message: i18n.t('creator.guestBody'), canUpgrade: false, needsAccount: true };
  }
  const status = await fetchCustomCaseStatus().catch(() => null);
  if (!status || !status.enforced || status.allowed) return null;
  if (!status.pro) {
    return { title: i18n.t('creator.proOnlyTitle'), message: i18n.t('creator.proOnlyBody', { count: status.limit }), canUpgrade: true, needsAccount: false };
  }
  return { title: i18n.t('creator.limitTitle'), message: i18n.t('creator.limitBody', { count: status.limit }), canUpgrade: false, needsAccount: false };
}
