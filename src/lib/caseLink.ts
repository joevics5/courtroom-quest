import i18n from '../i18n';
import { supabase } from './supabase';

/**
 * Shareable case pages.
 *
 * Every published case has a public page anyone can open without signing in:
 *
 *   https://www.courtroomgambit.app/case/<case uuid>
 *
 * It shows the description, the witnesses and their statements and the evidence, with a big Play button.
 * Pressing Play remembers the case, takes the player to the app, asks them to play as a guest or sign up
 * if they aren't signed in, and then opens that case (the side-and-accept screen, then the investigation).
 */

/** The address links are built on, always the canonical one (not whichever host the page was opened on). */
export const SITE_URL = 'https://www.courtroomgambit.app';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING_KEY = 'cq_pending_case';
/** A remembered case stops being offered after this long (the player left halfway and came back days later). */
const PENDING_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export function isCaseId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** Which side a link sends the player to. In the address it is written ?side=prosecute or ?side=defend. */
export type CaseSide = 'prosecution' | 'defense';

/** Reads the side from a link, forgivingly (prosecute / prosecution, defend / defense / defence, any case). */
export function parseSide(value: unknown): CaseSide | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'prosecute' || v === 'prosecution' || v === 'prosecutor') return 'prosecution';
  if (v === 'defend' || v === 'defense' || v === 'defence') return 'defense';
  return null;
}

/** The shareable link for a case, optionally for one side: .../case/<id>?side=prosecute or ?side=defend. */
export function buildCaseLink(caseId: string, origin: string = SITE_URL, side?: CaseSide | null): string {
  const base = `${origin.replace(/\/+$/, '')}/case/${caseId}`;
  return side ? `${base}?side=${side === 'prosecution' ? 'prosecute' : 'defend'}` : base;
}

export interface PendingCase {
  id: string;
  /** Set when the link named a side: the player goes straight into the investigation on that side. */
  side: CaseSide | null;
}

export function rememberPendingCase(id: string, side: CaseSide | null = null, now: number = Date.now()): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ id, side, at: now }));
  } catch {
    /* private mode: the case just won't survive a reload */
  }
}

/**
 * The same information, carried in the page change itself (history state). It is a backup for the saved copy:
 * if the browser refuses to save anything (private mode), Play still opens the case.
 */
export function pendingCaseFromState(state: unknown): PendingCase | null {
  const p = (state as { pendingCase?: { id?: unknown; side?: unknown } } | null)?.pendingCase;
  if (!p || !isCaseId(p.id)) return null;
  return { id: p.id, side: parseSide(p.side) };
}

export function readPendingCase(now: number = Date.now()): PendingCase | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: unknown; side?: unknown; at?: unknown };
    if (!isCaseId(parsed.id) || typeof parsed.at !== 'number' || now - parsed.at > PENDING_TTL_MS) {
      window.localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return { id: parsed.id, side: parseSide(parsed.side) };
  } catch {
    return null;
  }
}

export function clearPendingCase(): void {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to clear */
  }
}

// ---- what the public page shows (the server sends only these fields, see get_public_case) ----

export interface PublicCaseInfo {
  id: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  case_type: string | null;
  difficulty: string | null;
  jurisdiction: string | null;
  court_type: string | null;
  location: string | null;
  time_period: string | null;
  estimated_minutes: number | null;
  defendant_name: string | null;
  image_url: string | null;
  versus: string | null;
  case_category: string | null;
  is_famous: boolean;
  requested_relief: { primary?: string; financial?: string; penalty?: string; additional?: string[] } | null;
}

export interface PublicWitness {
  id: string;
  name: string;
  role: string | null;
  age: number | null;
  occupation: string | null;
  relationship: string | null;
  background: string | null;
  base_testimony: string | null;
  photo_url: string | null;
}

export interface PublicEvidence {
  id: string;
  exhibit_label: string | null;
  title: string;
  description: string | null;
  evidence_type: string;
  content: string | null;
  file_url: string | null;
}

export interface PublicCase {
  case: PublicCaseInfo;
  witnesses: PublicWitness[];
  evidence: PublicEvidence[];
}

/** Reads a case's public page. Null when there is no such case or it isn't public (drafts, players' own cases). */
export async function fetchPublicCase(caseId: string): Promise<PublicCase | null> {
  if (!isCaseId(caseId)) return null;
  const { data, error } = await (supabase as any).rpc('get_public_case', { p_case_id: caseId });
  if (error) throw error;
  if (!data || typeof data !== 'object' || !(data as any).case) return null;
  const d = data as Partial<PublicCase>;
  return { case: d.case as PublicCaseInfo, witnesses: d.witnesses ?? [], evidence: d.evidence ?? [] };
}

/** The line sent along with a case's link: it says what to do, not just what the link is. */
export function caseShareText(title: string): string {
  return i18n.t('shareCase.message', { title });
}
