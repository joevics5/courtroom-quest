import { beforeEach, describe, expect, it, vi } from 'vitest';

let locale = 'it';
vi.mock('../i18n', () => ({ default: { get language() { return locale; } } }));

const rows: Record<string, any> = {};
let queries = 0;
const builder = () => {
  const q: any = { filters: {} as Record<string, string> };
  q.select = (cols: string) => { q.cols = cols; return q; };
  q.eq = (k: string, v: string) => { q.filters[k] = v; return q; };
  q.maybeSingle = async () => { queries++; return { data: rows[`${q.filters.case_id}|${q.filters.lang}`] ?? null, error: null }; };
  q.then = (resolve: (v: any) => void) => {
    queries++;
    const out = Object.entries(rows)
      .filter(([k]) => k.endsWith(`|${q.filters.lang}`))
      .map(([k, v]) => ({ case_id: k.split('|')[0], text: v.data.case ?? null }));
    resolve({ data: out, error: null });
  };
  return q;
};
vi.mock('./supabase', () => ({ supabase: { from: () => builder() } }));

import {
  clearCaseTranslationCache, getCaseTranslation, localizeCase, localizeCaseDetails, localizeCases, localizeEvidence, localizeWitnesses
} from './caseTranslations';

const baseCase: any = { id: 'c1', title: 'The Museum Theft', subtitle: 'A night at the museum', description: 'Someone took the painting.', requested_relief: { primary: 'A conviction for theft', additional: ['A ban from museums'] }, difficulty: 'easy', created_at: 'x' };
const witnesses: any[] = [
  { id: 'w1', case_id: 'c1', name: 'Mario Rossi', role: 'security guard', background: 'Works nights.', base_testimony: 'I saw nobody.', occupation: 'Guard', relationship: 'none', knowledge_scope: { secret: 'He was asleep' }, personality_traits: ['nervous'] },
  { id: 'w2', case_id: 'c1', name: 'Anna Verdi', role: 'curator', background: 'Runs the museum.', base_testimony: 'It was gone at nine.', occupation: null, relationship: null }
];
const evidence: any[] = [
  { id: 'e1', case_id: 'c1', exhibit_label: 'Exhibit A', title: 'Security log', description: 'Door log', content: 'Door opened 02:14', file_data: 'log.pdf', tags: ['log', 'door'], ai_description: 'A printed log showing...' },
  { id: 'e2', case_id: 'c1', exhibit_label: 'Exhibit B', title: 'Photo', description: 'Empty frame', content: null, tags: [] }
];
const italian = {
  case: { title: 'Il furto al museo', subtitle: 'Una notte al museo', description: 'Qualcuno ha portato via il dipinto.', requested_relief: { primary: 'Una condanna per furto', additional: ['Il divieto di entrare nei musei'] } },
  witnesses: { w1: { role: 'guardia giurata', background: 'Lavora di notte.', base_testimony: 'Non ho visto nessuno.' }, w2: { role: 'curatrice', base_testimony: 'Alle nove non c\'era più.' } },
  evidence: { e1: { exhibit_label: 'Prova A', title: 'Registro degli accessi', description: 'Registro della porta', content: 'Porta aperta alle 02:14', tags: ['registro', 'porta'] } }
};

describe('case translations', () => {
  beforeEach(() => {
    locale = 'it';
    queries = 0;
    for (const k of Object.keys(rows)) delete rows[k];
    rows['c1|it'] = { data: italian };
    clearCaseTranslationCache();
  });

  it('lays the Italian text over the case, the witnesses and the evidence', () => {
    expect(localizeCase(baseCase, italian).title).toBe('Il furto al museo');
    expect(localizeCase(baseCase, italian).requested_relief).toEqual({ primary: 'Una condanna per furto', additional: ['Il divieto di entrare nei musei'] });
    const w = localizeWitnesses(witnesses, italian);
    expect(w[0].role).toBe('guardia giurata');
    expect(w[0].base_testimony).toBe('Non ho visto nessuno.');
    const e = localizeEvidence(evidence, italian);
    expect(e[0].title).toBe('Registro degli accessi');
    expect(e[0].tags).toEqual(['registro', 'porta']);
  });

  it('never touches names or anything the AI alone reads', () => {
    const w = localizeWitnesses(witnesses, italian)[0] as any;
    expect(w.name).toBe('Mario Rossi');
    expect(w.knowledge_scope).toEqual({ secret: 'He was asleep' });
    expect(w.personality_traits).toEqual(['nervous']);
    const e = localizeEvidence(evidence, italian)[0] as any;
    expect(e.ai_description).toBe('A printed log showing...');
    expect(e.file_data).toBe('log.pdf'); // not translated in this sample: stays English
  });

  it('keeps the English for anything the translation lacks, and ignores empty or mismatched values', () => {
    const w = localizeWitnesses(witnesses, italian)[1];
    expect(w.role).toBe('curatrice');
    expect(w.background).toBe('Runs the museum.'); // missing in the translation
    const messy = { case: { title: '   ', description: 42, requested_relief: 'wrong kind' }, evidence: { e1: { tags: ['only one'] } } } as any;
    const c = localizeCase(baseCase, messy);
    expect(c.title).toBe('The Museum Theft');
    expect(c.description).toBe('Someone took the painting.');
    expect(c.requested_relief).toEqual({ primary: 'A conviction for theft', additional: ['A ban from museums'] });
    // an object with a missing key, or a longer list, is not the same shape: the English stays
    const wrong = { case: { requested_relief: { primary: 'Una condanna' } } } as any;
    expect(localizeCase(baseCase, wrong).requested_relief).toEqual({ primary: 'A conviction for theft', additional: ['A ban from museums'] });
    expect(localizeEvidence(evidence, messy)[0].tags).toEqual(['log', 'door']); // a different number of tags: not used
  });

  it('does not change the objects it was given (the cached English must stay English)', () => {
    const before = JSON.stringify(baseCase);
    localizeCase(baseCase, italian);
    localizeWitnesses(witnesses, italian);
    expect(JSON.stringify(baseCase)).toBe(before);
    expect(witnesses[0].role).toBe('security guard');
  });

  it('fetches nothing for a player who reads English', async () => {
    locale = 'en';
    expect(await getCaseTranslation('c1')).toBeNull();
    expect(await localizeCases([baseCase])).toEqual([baseCase]);
    expect(queries).toBe(0);
  });

  it('gives the case list in the player\'s language with one query, and caches it', async () => {
    const other = { ...baseCase, id: 'c2', title: 'No translation yet' };
    const out = await localizeCases([baseCase, other]);
    expect(out[0].title).toBe('Il furto al museo');
    expect(out[1].title).toBe('No translation yet');
    await localizeCases([baseCase]);
    expect(queries).toBe(1);
  });

  it('gives the full case with witnesses and evidence', async () => {
    const full = await localizeCaseDetails({ ...baseCase, witnesses, evidence } as any);
    expect(full.title).toBe('Il furto al museo');
    expect(full.witnesses[0].role).toBe('guardia giurata');
    expect(full.evidence[0].exhibit_label).toBe('Prova A');
  });

  it('shows the English when the case has no translation in that language', async () => {
    locale = 'fr';
    const full = await localizeCaseDetails({ ...baseCase, witnesses, evidence } as any);
    expect(full.title).toBe('The Museum Theft');
  });
});

describe('localised names', () => {
  it('shows the local names and tells the AI which English names they stand for', async () => {
    const { caseNamesNote } = await import('./caseTranslations');
    locale = 'es';
    clearCaseTranslationCache();
    for (const key of Object.keys(rows)) delete rows[key];
    rows['c-names|es'] = { data: { names: { 'Maya Chen': 'Marta Cruz' }, case: { defendant_name: 'Marta Cruz' }, witnesses: { w1: { name: 'Marta Cruz' } } } };
    const out: any = await localizeCaseDetails({ id: 'c-names', defendant_name: 'Maya Chen', witnesses: [{ id: 'w1', name: 'Maya Chen' }], evidence: [] } as any, 'es');
    expect(out.defendant_name).toBe('Marta Cruz');
    expect(out.witnesses[0].name).toBe('Marta Cruz');
    expect(caseNamesNote()).toContain('Maya Chen = Marta Cruz');
    locale = 'en';
    expect(caseNamesNote()).toBe('');
  });
});
