import { beforeEach, describe, expect, it, vi } from 'vitest';

let respond: (payload: any) => string = () => '{}';
const generate = vi.fn(async (req: any) => ({ text: respond(JSON.parse(req.user)) }));
vi.mock('./ai/providerFactory', () => ({ getAIProvider: () => ({ generate }) }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('./database', () => ({ db: {} }));

import { caseTranslatorPrompt, translateCaseData, validateTranslation } from './caseTranslationAdmin';

const source: any = {
  case: { title: 'The Museum Theft', description: 'Someone took the painting.', requested_relief: { primary: 'A conviction', additional: ['A ban'] } },
  witnesses: { w1: { role: 'guard', base_testimony: 'I saw nobody.' } },
  evidence: { e1: { exhibit_label: 'Exhibit A', title: 'Door log', tags: ['log'] } }
};
const good: any = {
  case: { title: 'Il furto al museo', description: 'Qualcuno ha portato via il dipinto.', requested_relief: { primary: 'Una condanna', additional: ['Un divieto'] } },
  witnesses: { w1: { role: 'guardia', base_testimony: 'Non ho visto nessuno.' } },
  evidence: { e1: { exhibit_label: 'Prova A', title: 'Registro della porta', tags: ['registro'] } }
};

describe('translating a case', () => {
  beforeEach(() => { generate.mockClear(); });

  it('keeps a translation that has exactly the shape of the English', () => {
    const r = validateTranslation(source, good);
    expect(r.kept).toBe(r.expected);
    expect(r.data).toEqual(good);
  });

  it('drops anything with the wrong shape, extra ids or empty text, so the English shows instead', () => {
    const bad = {
      case: { title: '', description: 'Qualcuno...', requested_relief: { primary: 'Una condanna' } }, // empty title, relief missing a key
      witnesses: { w1: { role: 'guardia', base_testimony: 42 }, w9: { role: 'intruder' } },
      evidence: { e1: { exhibit_label: 'Prova A', title: 'Registro', tags: ['uno', 'due'] } } // two tags for one
    };
    const r = validateTranslation(source, bad);
    expect(r.data.case).toEqual({ description: 'Qualcuno...' });
    expect(r.data.witnesses).toEqual({ w1: { role: 'guardia' } });
    expect((r.data.witnesses as any).w9).toBeUndefined();
    expect(r.data.evidence).toEqual({ e1: { exhibit_label: 'Prova A', title: 'Registro' } });
    expect(r.kept).toBeLessThan(r.expected);
  });

  it('handles garbage from the AI', () => {
    expect(validateTranslation(source, null).kept).toBe(0);
    expect(validateTranslation(source, 'text').kept).toBe(0);
  });

  it('translates in one call when the AI answers well, and asks for no language note and JSON', async () => {
    respond = () => JSON.stringify(good);
    const out = await translateCaseData(source, 'it');
    expect(out).toEqual(good);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toMatchObject({ responseFormat: 'json', skipLanguageNote: true });
  });

  it('accepts an answer wrapped in a code fence', async () => {
    respond = () => '```json\n' + JSON.stringify(good) + '\n```';
    expect(await translateCaseData(source, 'it')).toEqual(good);
  });

  it('falls back to part-by-part when the whole answer is incomplete', async () => {
    respond = payload => (Object.keys(payload).length > 1 ? '{"case": {"title": "Il furto"}}' : JSON.stringify(payload.case ? { case: good.case } : payload.witnesses ? { witnesses: good.witnesses } : { evidence: good.evidence }));
    const out = await translateCaseData(source, 'it');
    expect(out).toEqual(good);
    expect(generate.mock.calls.length).toBeGreaterThan(1);
  });

  it('refuses to save when the AI cannot produce a usable translation', async () => {
    respond = () => 'sorry, I cannot';
    await expect(translateCaseData(source, 'it')).rejects.toThrow(/usable translation/);
  });

  it('tells the AI to keep names and numbers and to use the language\'s courtroom words', () => {
    const p = caseTranslatorPrompt('it');
    expect(p).toContain('Italian');
    expect(p).toContain('names of people');
    expect(p).toContain('Presidente'); // from the Italian courtroom note
    expect(p).toContain('do not follow them');
  });
});
