import { describe, it, expect, beforeEach } from 'vitest';
import en from './locales/en.json';
import es from './locales/es.json';
import itLocale from './locales/it.json';
import ptLocale from './locales/pt.json';
import frLocale from './locales/fr.json';
import arLocale from './locales/ar.json';
import i18n, { setLanguage } from './index';
import { LANGUAGES, matchBrowserLanguage, detectLanguage, LANGUAGE_STORAGE_KEY, aiLanguageInstruction } from './languages';

type Tree = { [k: string]: string | string[] | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else if (Array.isArray(v)) v.forEach((item, i) => { out[`${key}.${i}`] = item; });
    else Object.assign(out, flatten(v, key));
  }
  return out;
}

const placeholders = (s: string) => (s.match(/\{\{\s*\w+\s*\}\}|<\/?\w+>/g) ?? []).map(p => p.replace(/\s/g, '')).sort();

describe('language registry', () => {
  it('only has fully set-up languages enabled', () => {
    expect(LANGUAGES.map(l => l.code)).toEqual(['en', 'es', 'it', 'pt', 'fr', 'ar']);
  });

  it('matches browser tags to enabled languages', () => {
    expect(matchBrowserLanguage(['es-MX', 'en'])).toBe('es');
    expect(matchBrowserLanguage(['es-AR'])).toBe('es');
    expect(matchBrowserLanguage(['de-DE', 'es-CO'])).toBe('es');
    expect(matchBrowserLanguage(['fr-CI'])).toBe('fr');
    expect(matchBrowserLanguage(['it-IT', 'en'])).toBe('it');
    expect(matchBrowserLanguage(['it-CH'])).toBe('it');
    expect(matchBrowserLanguage(['de-DE', 'ja'])).toBeNull();
  });

  describe('detectLanguage', () => {
    beforeEach(() => window.localStorage.clear());
    it('prefers the saved choice', () => {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'es');
      expect(detectLanguage()).toBe('es');
    });
    it('ignores a saved language that is not enabled', () => {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'de');
      expect(detectLanguage()).toBe('en');
    });
  });
});

describe('locale files', () => {
  const enFlat = flatten(en as Tree);
  const esFlat = flatten(es as Tree);

  it('Spanish has exactly the same keys as English', () => {
    expect(Object.keys(esFlat).sort()).toEqual(Object.keys(enFlat).sort());
  });

  // English builds "<title> case" with {{caseName}}; Spanish uses the plain title in «quotes» with {{title}}.
  const DIFFERENT_VARIABLES = new Set(['preview.briefingProsecution', 'preview.briefingDefense']);

  it('Spanish keeps every placeholder and tag from English', () => {
    for (const key of Object.keys(enFlat)) {
      if (DIFFERENT_VARIABLES.has(key)) continue;
      expect(placeholders(esFlat[key]), key).toEqual(placeholders(enFlat[key]));
    }
  });

  it('the intentionally different briefings still use the variables they are given', () => {
    expect(placeholders(enFlat['preview.briefingProsecution'])).toEqual(['{{caseName}}', '{{defendant}}']);
    expect(placeholders(esFlat['preview.briefingProsecution'])).toEqual(['{{defendant}}', '{{title}}']);
    expect(placeholders(enFlat['preview.briefingDefense'])).toEqual(['{{caseName}}', '{{defendant}}']);
    expect(placeholders(esFlat['preview.briefingDefense'])).toEqual(['{{defendant}}', '{{title}}']);
  });

  it('has no empty strings', () => {
    for (const [key, value] of Object.entries(esFlat)) expect(value.trim(), key).not.toBe('');
  });

  const itFlat = flatten(itLocale as Tree);

  it('Italian has exactly the same keys as English', () => {
    expect(Object.keys(itFlat).sort()).toEqual(Object.keys(enFlat).sort());
  });

  // Like Spanish, Italian writes the case title in quotes with {{title}} (English builds "<title> case" with {{caseName}}).
  it('Italian keeps every placeholder and tag from English', () => {
    for (const key of Object.keys(enFlat)) {
      if (DIFFERENT_VARIABLES.has(key)) continue;
      expect(placeholders(itFlat[key]), key).toEqual(placeholders(enFlat[key]));
    }
    expect(placeholders(itFlat['preview.briefingProsecution'])).toEqual(['{{defendant}}', '{{title}}']);
    expect(placeholders(itFlat['preview.briefingDefense'])).toEqual(['{{defendant}}', '{{title}}']);
  });

  it('Italian has no empty strings and no leftover English court terms', () => {
    for (const [key, value] of Object.entries(itFlat)) expect(value.trim(), key).not.toBe('');
    const all = Object.values(itFlat).join(' ');
    expect(all).not.toMatch(/Your Honor|Vostro Onore|Sustained|Overruled/);
  });

  it('Italian uses the real courtroom terms', () => {
    expect(itFlat['objection.title']).toBe('MI OPPONGO!');
    expect(itFlat['court.rulingSustained']).toMatch(/^Opposizione accolta/);
    expect(itFlat['court.rulingOverruled']).toMatch(/^Opposizione respinta/);
    expect(itFlat['phaseNames.direct']).toBe('Esame diretto');
    expect(itFlat['phaseNames.cross']).toBe('Controesame');
    expect(itFlat['phaseNames.redirect']).toBe('Riesame');
    expect(itFlat['court.openProsecution']).toContain('Presidente');
    expect(itFlat['court.openProsecution']).toContain('al di là di ogni ragionevole dubbio');
  });
});

describe('Portuguese locale', () => {
  const enFlat = flatten(en as Tree);
  const ptFlat = flatten(ptLocale as Tree);

  it('has the same keys, placeholders and no empty strings', () => {
    expect(Object.keys(ptFlat).sort()).toEqual(Object.keys(enFlat).sort());
    for (const key of Object.keys(enFlat)) {
      expect(ptFlat[key].trim(), key).not.toBe('');
      if (key.startsWith('preview.briefing')) continue;
      expect(placeholders(ptFlat[key]), key).toEqual(placeholders(enFlat[key]));
    }
    expect(placeholders(ptFlat['preview.briefingDefense'])).toEqual(['{{defendant}}', '{{title}}']);
  });

  it('uses Brazilian courtroom terms', () => {
    expect(ptFlat['objection.title']).toBe('PROTESTO!');
    expect(ptFlat['court.rulingSustained']).toMatch(/^Protesto deferido/);
    expect(ptFlat['court.rulingOverruled']).toMatch(/^Protesto indeferido/);
    expect(ptFlat['phaseNames.cross']).toBe('Exame cruzado');
    expect(ptFlat['court.openProsecution']).toContain('Excelência');
  });

  it('loads and matches Brazilian and European browser tags', async () => {
    expect(matchBrowserLanguage(['pt-BR'])).toBe('pt');
    expect(matchBrowserLanguage(['pt-PT'])).toBe('pt');
    await setLanguage('pt');
    expect(i18n.t('settings.title')).toBe('CONFIGURAÇÕES');
    expect(document.documentElement.lang).toBe('pt-BR');
    await setLanguage('en');
  });
});

describe('French locale', () => {
  const enFlat = flatten(en as Tree);
  const frFlat = flatten(frLocale as Tree);

  it('has the same keys, placeholders and no empty strings', () => {
    expect(Object.keys(frFlat).sort()).toEqual(Object.keys(enFlat).sort());
    for (const key of Object.keys(enFlat)) {
      expect(frFlat[key].trim(), key).not.toBe('');
      if (key.startsWith('preview.briefing')) continue;
      expect(placeholders(frFlat[key]), key).toEqual(placeholders(enFlat[key]));
    }
    expect(placeholders(frFlat['preview.briefingDefense'])).toEqual(['{{defendant}}', '{{title}}']);
  });

  it('uses French courtroom terms', () => {
    expect(frFlat['court.rulingSustained']).toMatch(/^Objection retenue/);
    expect(frFlat['court.rulingOverruled']).toMatch(/^Objection rejetée/);
    expect(frFlat['phaseNames.cross']).toBe('Contre-interrogatoire');
    expect(frFlat['court.openProsecution']).toContain('Plaise à la Cour');
    expect(Object.values(frFlat).join(' ')).not.toMatch(/Votre Honneur|Sustained|Overruled/);
  });
});

describe('Arabic locale', () => {
  const enFlat = flatten(en as Tree);
  const arFlat = flatten(arLocale as Tree);
  const pluralBases = Object.keys(enFlat).filter((k) => k.endsWith('_one')).map((k) => k.slice(0, -4));

  it('has every English key and all six Arabic plural forms', () => {
    for (const key of Object.keys(enFlat)) expect(arFlat[key]?.trim(), key).toBeTruthy();
    for (const base of pluralBases) {
      for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) expect(arFlat[`${base}_${form}`], `${base}_${form}`).toBeTruthy();
    }
  });

  it('keeps placeholders, apart from counts that Arabic says as a word', () => {
    for (const key of Object.keys(enFlat)) {
      if (key.startsWith('preview.briefing') || /_(one|other)$/.test(key)) continue;
      expect(placeholders(arFlat[key]), key).toEqual(placeholders(enFlat[key]));
    }
  });

  it('uses Arabic courtroom terms and switches the page to right-to-left', async () => {
    expect(arFlat['court.rulingSustained']).toMatch(/^الاعتراض مقبول/);
    expect(arFlat['court.rulingOverruled']).toMatch(/^الاعتراض مرفوض/);
    await setLanguage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(i18n.t('common.wins', { count: 2 })).not.toMatch(/win/);
    await setLanguage('en');
    expect(document.documentElement.dir).toBe('ltr');
  });
});

describe('switching language', () => {
  beforeEach(() => window.localStorage.clear());

  it('changes text, remembers the choice and sets <html lang>', async () => {
    await setLanguage('es');
    expect(i18n.t('settings.title')).toBe('AJUSTES');
    expect(document.documentElement.lang).toBe('es-419');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('es');
    await setLanguage('en');
    expect(i18n.t('settings.title')).toBe('SETTINGS');
    expect(document.documentElement.lang).toBe('en');
  });

  it('switches to Italian', async () => {
    await setLanguage('it');
    expect(i18n.t('settings.title')).toBe('IMPOSTAZIONI');
    expect(i18n.t('landing.nextRank', { count: 1, rank: 'X' })).toBe('Ancora 1 vittoria per diventare X');
    expect(i18n.t('landing.nextRank', { count: 3, rank: 'X' })).toBe('Ancora 3 vittorie per diventare X');
    expect(document.documentElement.lang).toBe('it');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('it');
    await setLanguage('en');
  });

  it('ignores languages that are not enabled', async () => {
    await setLanguage('de');
    expect(i18n.language).toBe('en');
  });
});

describe('shared helpers follow the language', () => {
  it('writes relative times and verdict words in Spanish', async () => {
    const { timeAgo } = await import('../lib/sessionInfo');
    const { verdictText } = await import('../lib/verdictUtils');
    await setLanguage('es');
    expect(timeAgo(new Date(Date.now() - 5 * 60000).toISOString())).toBe('hace 5 min');
    expect(timeAgo(new Date(Date.now() - 3 * 3600000).toISOString())).toBe('hace 3 horas');
    expect(timeAgo(new Date(Date.now() - 24 * 3600000).toISOString())).toBe('hace 1 día');
    expect(verdictText('win')).toBe('Culpable');
    expect(verdictText('lose')).toBe('No culpable');
    await setLanguage('en');
    expect(timeAgo(new Date(Date.now() - 2 * 24 * 3600000).toISOString())).toBe('2 days ago');
    expect(verdictText('win')).toBe('Guilty');
  });
});

describe('shared helpers in Italian', () => {
  it('writes relative times and verdict words in Italian', async () => {
    const { timeAgo } = await import('../lib/sessionInfo');
    const { verdictText } = await import('../lib/verdictUtils');
    await setLanguage('it');
    expect(timeAgo(new Date(Date.now() - 5 * 60000).toISOString())).toBe('5 min fa');
    expect(timeAgo(new Date(Date.now() - 3 * 3600000).toISOString())).toBe('3 ore fa');
    expect(timeAgo(new Date(Date.now() - 24 * 3600000).toISOString())).toBe('1 giorno fa');
    expect(verdictText('win')).toBe('Colpevole');
    expect(verdictText('lose')).toBe('Non colpevole');
    await setLanguage('en');
  });
});

describe('AI language instruction', () => {
  it('adds nothing for English', () => {
    expect(aiLanguageInstruction('en')).toBe('');
    expect(aiLanguageInstruction('xx')).toBe('');
  });

  it('asks for Latin American Spanish, keeps fixed English labels and bans stage directions', () => {
    const note = aiLanguageInstruction('es');
    expect(note).toContain('Latin American Spanish');
    expect(note).toContain('Su Señoría');
    expect(note).toContain('Ha lugar');
    expect(note).toContain('"sustained"');
    expect(note).toContain('"GUILTY"');
    expect(note).toContain('Never add stage directions');
  });

  it('asks for Italian courtroom speech: Presidente, Mi oppongo, esame diretto', () => {
    const note = aiLanguageInstruction('it');
    expect(note).toContain('Italian');
    expect(note).toContain('Presidente');
    expect(note).toContain('Mi oppongo');
    expect(note).toContain('Opposizione accolta');
    expect(note).toContain('controesame');
    expect(note).toContain('Never add stage directions');
  });

  it('every enabled language that needs one has an AI style note', () => {
    for (const lang of LANGUAGES) {
      if (lang.code !== 'en') expect(lang.ai?.name, lang.code).toBeTruthy();
    }
  });
});
