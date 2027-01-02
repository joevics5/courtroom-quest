/**
 * Case translations: the text a player reads, in the player's language.
 *
 * Only what players see is translated (see supabase/migrations/20261224000100_case_translations.sql): the case
 * title, subtitle, description and requested relief; each witness's role, background, written testimony,
 * occupation and relationship; each evidence item's label, title, description, content, file data and tags.
 * Names and all the AI-only data stay in English. A missing translation, or a missing field in one, simply
 * shows the English.
 *
 * The translation is laid over the loaded case in database.ts, for every player-facing screen. The admin and
 * custom-case editors ask for the raw English (`raw: true`), because they save what they load.
 */
import { supabase } from './supabase';
import i18n from '../i18n';
import { CASE_DATA_TTL_MS } from './dataCache';
import type { Case, Evidence, Witness } from '../types';

export interface CaseText { title?: string; subtitle?: string; description?: string; requested_relief?: unknown }
export interface WitnessText { role?: string; background?: string; base_testimony?: string; occupation?: string; relationship?: string }
export interface EvidenceText { exhibit_label?: string; title?: string; description?: string; content?: string; file_data?: string; tags?: string[] }
export interface CaseTranslationData {
  case?: CaseText;
  witnesses?: Record<string, WitnessText>;
  evidence?: Record<string, EvidenceText>;
  /** English name to the name used in this language, for people whose names were changed. */
  names?: Record<string, string>;
}

let activeNames: Record<string, string> = {};

/** Tells the AI which local names match the English ones in its private case notes. Empty when no names changed. */
export function caseNamesNote(): string {
  const pairs = Object.entries(activeNames).filter(([from, to]) => from !== to);
  if (!targetLanguage() || pairs.length === 0) return '';
  return (
    'NAMES: In this case the players know some people by different names from the ones in the private notes. ' +
    'Treat each pair as the same person and always use the second name: ' +
    pairs.map(([from, to]) => `${from} = ${to}`).join('; ') + '.'
  );
}

export const CASE_TEXT_KEYS = ['title', 'subtitle', 'description', 'requested_relief', 'defendant_name'] as const;
export const WITNESS_TEXT_KEYS = ['name', 'role', 'background', 'base_testimony', 'occupation', 'relationship'] as const;
export const EVIDENCE_TEXT_KEYS = ['exhibit_label', 'title', 'description', 'content', 'file_data', 'tags'] as const;

/**
 * A translation is only laid over the English when it has exactly the same shape: text for text (never empty),
 * a list of the same length for a list, and the same keys for an object (the requested relief is one).
 */
export function sameShape(original: unknown, value: unknown): boolean {
  if (typeof original === 'string') return typeof value === 'string' && value.trim() !== '';
  if (Array.isArray(original)) return Array.isArray(value) && value.length === original.length && original.every((o, i) => sameShape(o, value[i]));
  if (original && typeof original === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(original as object);
    return keys.length === Object.keys(value as object).length && keys.every(k => k in (value as object) && sameShape((original as any)[k], (value as any)[k]));
  }
  return false; // numbers, booleans, null: nothing to translate
}

function overlay<T extends object>(item: T, text: Record<string, unknown> | undefined, keys: readonly string[]): T {
  if (!text) return item;
  let out: T | null = null;
  for (const key of keys) {
    const original = (item as any)[key];
    if (sameShape(original, text[key])) {
      out = out ?? { ...item };
      (out as any)[key] = text[key];
    }
  }
  return out ?? item;
}

export const localizeCase = <T extends Case>(c: T, data?: CaseTranslationData | null): T => overlay(c, data?.case as any, CASE_TEXT_KEYS);
export const localizeWitnesses = (list: Witness[], data?: CaseTranslationData | null): Witness[] =>
  data?.witnesses ? list.map(w => overlay(w, data.witnesses![w.id] as any, WITNESS_TEXT_KEYS)) : list;
export const localizeEvidence = (list: Evidence[], data?: CaseTranslationData | null): Evidence[] =>
  data?.evidence ? list.map(e => overlay(e, data.evidence![e.id] as any, EVIDENCE_TEXT_KEYS)) : list;

// ---- reading translations (cached, so a case is fetched once per language) ----

const detail = new Map<string, { at: number; data: CaseTranslationData | null }>();
const lists = new Map<string, { at: number; texts: Map<string, CaseText> }>();

/** The language the player reads, or null for English (nothing to translate). */
export function targetLanguage(): string | null {
  // The language code ('es', 'pt'), which is what translations are saved under, not the locale ('es-419', 'pt-BR').
  const lang = i18n.resolvedLanguage || i18n.language;
  return lang && lang.toLowerCase() !== 'en' ? lang : null;
}

/** The full translation of one case, or null when there is none (or the player reads English). */
export async function getCaseTranslation(caseId: string, lang = targetLanguage()): Promise<CaseTranslationData | null> {
  if (!lang) return null;
  const key = `${caseId}|${lang}`;
  const hit = detail.get(key);
  if (hit && Date.now() - hit.at < CASE_DATA_TTL_MS) return hit.data;
  let data: CaseTranslationData | null = null;
  try {
    const { data: row, error } = await (supabase as any)
      .from('case_translations').select('data').eq('case_id', caseId).eq('lang', lang).maybeSingle();
    if (!error && row?.data && typeof row.data === 'object') data = row.data as CaseTranslationData;
  } catch { /* English is shown */ }
  detail.set(key, { at: Date.now(), data });
  return data;
}

/** Title, subtitle and description of every translated case in a language (one small query, for the case lists). */
export async function getCaseTexts(lang: string): Promise<Map<string, CaseText>> {
  const hit = lists.get(lang);
  if (hit && Date.now() - hit.at < CASE_DATA_TTL_MS) return hit.texts;
  const texts = new Map<string, CaseText>();
  try {
    const { data, error } = await (supabase as any).from('case_translations').select('case_id, text:data->case').eq('lang', lang);
    if (!error) for (const row of (data || []) as { case_id: string; text: CaseText | null }[]) if (row.text) texts.set(row.case_id, row.text);
  } catch { /* English is shown */ }
  lists.set(lang, { at: Date.now(), texts });
  return texts;
}

/** A list of cases (the case board) in the player's language. */
export async function localizeCases<T extends Case>(cases: T[], lang = targetLanguage()): Promise<T[]> {
  if (!lang || cases.length === 0) return cases;
  const texts = await getCaseTexts(lang);
  if (texts.size === 0) return cases;
  return cases.map(c => localizeCase(c, texts.has(c.id) ? { case: texts.get(c.id) } : null));
}

/** One case with its witnesses and evidence, in the player's language. */
export async function localizeCaseDetails<T extends Case & { evidence: Evidence[]; witnesses: Witness[] }>(c: T, lang = targetLanguage()): Promise<T> {
  const data = await getCaseTranslation(c.id, lang);
  activeNames = data?.names || {};
  if (!data) return c;
  return { ...localizeCase(c, data), evidence: localizeEvidence(c.evidence, data), witnesses: localizeWitnesses(c.witnesses, data) };
}

/** For tests and after an admin saves a translation. */
export function clearCaseTranslationCache(): void {
  detail.clear();
  lists.clear();
}
