/**
 * The game's languages.
 *
 * Only languages that are fully set up are active. The rest stay commented out until their
 * interface file, glossary and fonts are done — to launch one, add its locale file, register
 * its loader in ./index.ts, and uncomment its line here.
 *
 * `code` is the app's own key; `htmlLang` is the real BCP-47 tag written to <html lang>.
 * Spanish is Latin American Spanish (es-419), not Spain Spanish.
 */
export interface LanguageInfo {
  code: string;
  /** Name written in the language itself, shown in the picker */
  nativeName: string;
  englishName: string;
  htmlLang: string;
  dir: 'ltr' | 'rtl';
  /**
   * How to tell the AI which language to write in, plus the courtroom vocabulary to use.
   * Left out for English (the prompts are already English).
   */
  ai?: { name: string; style: string };
}

export const LANGUAGES: LanguageInfo[] = [
  { code: 'en', nativeName: 'English', englishName: 'English', htmlLang: 'en', dir: 'ltr' },
  {
    code: 'es',
    nativeName: 'Español (Latinoamérica)',
    englishName: 'Spanish (Latin America)',
    htmlLang: 'es-419',
    dir: 'ltr',
    ai: {
      name: 'Latin American Spanish',
      style:
        'Write the way people speak in oral, adversarial courtrooms in Latin America (Mexico, Colombia, Peru, Chile). ' +
        'Address the judge as "Su Señoría" and use "usted" in court. Use these terms: objeción; the judge rules "Ha lugar" ' +
        '(sustained) or "No ha lugar" (overruled); interrogatorio directo; contrainterrogatorio; interrogatorio redirecto; ' +
        'alegato de apertura; alegato de clausura; Fiscalía (prosecution); Defensa (defense); la persona acusada; ' +
        'pregunta sugestiva; testimonio de oídas; prueba (evidence); veredicto "culpable" or "no culpable"; ' +
        '"más allá de toda duda razonable"; "carga de la prueba". Avoid gendered wording when a person\'s gender is not known.'
    }
  },
  {
    code: 'it',
    nativeName: 'Italiano',
    englishName: 'Italian',
    htmlLang: 'it',
    dir: 'ltr',
    ai: {
      name: 'Italian',
      style:
        'Write the way Italian courts speak in a trial under the adversarial (accusatorio) procedure. ' +
        'Address the judge as "Presidente" (never "Vostro Onore") and use the formal "Lei" in court. ' +
        'Use these terms: the objection is "opposizione" and a lawyer says "Mi oppongo" (for example "Mi oppongo alla domanda, Presidente"); ' +
        'the judge rules "Opposizione accolta" (the question is not admitted) or "Opposizione respinta" (the question is admitted); ' +
        'esame diretto; controesame; riesame; esposizione introduttiva (opening statement); discussione finale (closing: the prosecutor\'s requisitoria, ' +
        'the defense\'s arringa); pubblico ministero or pubblica accusa (prosecution); difesa (defense); l\'imputato; domanda suggestiva; ' +
        'domanda nociva alla sincerità delle risposte; testimonianza indiretta ("de relato"); prova (evidence); verdetto "colpevole" or "non colpevole"; ' +
        '"al di là di ogni ragionevole dubbio"; "onere della prova"; the judge or jury retires to the "camera di consiglio". ' +
        'Avoid gendered wording when a person\'s gender is not known.'
    }
  },
  {
    code: 'pt',
    nativeName: 'Português (Brasil)',
    englishName: 'Portuguese (Brazil)',
    htmlLang: 'pt-BR',
    dir: 'ltr',
    ai: {
      name: 'Brazilian Portuguese',
      style:
        'Write the way people speak in a Brazilian courtroom (Tribunal do Júri and criminal hearings). ' +
        'Address the judge as "Excelência" or "Vossa Excelência" and use "o senhor" / "a senhora" in court, never "Meritíssimo Juiz" in every line. ' +
        'Use these terms: protesto (objection); the judge rules "Protesto deferido" (sustained) or "Protesto indeferido" (overruled); ' +
        'exame direto; exame cruzado; reinquirição; exposição inicial (opening statement); alegações finais (closing); ' +
        'Ministério Público or Acusação (prosecution); Defesa; o réu / a ré; pergunta indutiva; testemunho de "ouvir dizer"; prova; veredito; ' +
        '"culpado" or "não culpado"; "além de qualquer dúvida razoável"; "ônus da prova"; the jury is the "Conselho de Sentença" and votes in the "sala secreta". ' +
        'Use Brazilian spelling and vocabulary, not European Portuguese. Avoid gendered wording when a person\'s gender is not known.'
    }
  },
  {
    code: 'fr',
    nativeName: 'Français',
    englishName: 'French',
    htmlLang: 'fr',
    dir: 'ltr',
    ai: {
      name: 'French',
      style:
        'Write standard French as spoken in courtrooms in France and Francophone Africa, always with \"vous\". ' +
        'Address the presiding judge as \"Monsieur le Président\" or \"Madame la Présidente\" when the gender is known, otherwise \"la Cour\" (\"Plaise à la Cour\"); never \"Votre Honneur\". ' +
        'Use these terms: \"Objection\" and the judge rules \"Objection retenue\" (sustained) or \"Objection rejetée\" (overruled); ' +
        'interrogatoire principal; contre-interrogatoire; interrogatoire supplémentaire; exposé introductif; réquisitoire (prosecution closing); plaidoirie (defense closing); ' +
        'l\'accusation / le ministère public; la défense; l\'accusé / l\'accusée; question suggestive; ouï-dire; pièce; verdict \"coupable\" or \"non coupable\"; ' +
        '\"au-delà de tout doute raisonnable\"; \"la charge de la preuve\". Avoid gendered wording when a person\'s gender is not known.'
    }
  },
  {
    code: 'ar',
    nativeName: 'العربية',
    englishName: 'Arabic',
    htmlLang: 'ar-SA',
    dir: 'rtl',
    ai: {
      name: 'Arabic',
      style:
        'Write Modern Standard Arabic as used in courtrooms across the Arab world, never a single country\'s dialect. ' +
        'Address the judge as \"سيادة القاضي\" or \"عدالة المحكمة\". ' +
        'Use these terms: \"اعتراض\" and the judge rules \"الاعتراض مقبول\" (sustained) or \"الاعتراض مرفوض\" (overruled); ' +
        'الاستجواب المباشر; الاستجواب المضاد; إعادة الاستجواب; المرافعة الافتتاحية; المرافعة الختامية; ' +
        'الادعاء (prosecution); الدفاع; المتهم; سؤال إيحائي; شهادة سماعية; الدليل; الحكم; \"مذنب\" أو \"غير مذنب\"; ' +
        '\"بما لا يدع مجالاً للشك المعقول\"; \"عبء الإثبات\". Keep people\'s names as written in the case file, and use Western digits.'
    }
  }
  // { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', htmlLang: 'hi', dir: 'ltr' },
  // { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', htmlLang: 'id', dir: 'ltr' },
  // { code: 'de', nativeName: 'Deutsch', englishName: 'German', htmlLang: 'de', dir: 'ltr' },
  // { code: 'ja', nativeName: '日本語', englishName: 'Japanese', htmlLang: 'ja', dir: 'ltr' },
  // { code: 'ru', nativeName: 'Русский', englishName: 'Russian', htmlLang: 'ru', dir: 'ltr' },
  // { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', htmlLang: 'tr', dir: 'ltr' },
  // { code: 'ko', nativeName: '한국어', englishName: 'Korean', htmlLang: 'ko', dir: 'ltr' },
  // { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', htmlLang: 'vi', dir: 'ltr' },
  // { code: 'pl', nativeName: 'Polski', englishName: 'Polish', htmlLang: 'pl', dir: 'ltr' },
  // { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', htmlLang: 'nl', dir: 'ltr' },
  // { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', htmlLang: 'bn', dir: 'ltr' },
  // { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', htmlLang: 'ur', dir: 'rtl' },
  // { code: 'th', nativeName: 'ไทย', englishName: 'Thai', htmlLang: 'th', dir: 'ltr' },
  // { code: 'zh', nativeName: '简体中文', englishName: 'Chinese (Simplified)', htmlLang: 'zh-Hans', dir: 'ltr' },
];

export const DEFAULT_LANGUAGE = 'en';
export const LANGUAGE_STORAGE_KEY = 'cq-lang';

export function getLanguage(code: string | null | undefined): LanguageInfo | undefined {
  return LANGUAGES.find(l => l.code === code);
}

export function isEnabledLanguage(code: string | null | undefined): boolean {
  return !!getLanguage(code);
}

/** 'es-MX' -> 'es'. Returns the app code of the first enabled match, or null. */
export function matchBrowserLanguage(tags: readonly string[]): string | null {
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0];
    if (isEnabledLanguage(base)) return base;
  }
  return null;
}

/** Saved choice first, then the browser's language, then English. */
export function detectLanguage(): string {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isEnabledLanguage(saved)) return saved as string;
  } catch {
    /* storage can be blocked; fall through */
  }
  const tags = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  return matchBrowserLanguage(tags.filter(Boolean)) ?? DEFAULT_LANGUAGE;
}

/**
 * One extra instruction added to every game AI request so replies come back in the player's language.
 * English players get nothing extra. Fixed labels the game reads (JSON keys, "sustained", "win", "GUILTY"...)
 * must stay in English, and replies must never include stage directions.
 */
export function aiLanguageInstruction(code: string | null | undefined): string {
  const ai = getLanguage(code)?.ai;
  if (!ai) return '';
  return (
    `LANGUAGE: Write everything the players will read or hear (speech, testimony, questions, rulings, reasoning, summaries) in ${ai.name}. ` +
    `${ai.style} ` +
    'Keep every JSON key and every fixed label the instructions ask for exactly as written in English ' +
    '(for example "sustained", "overruled", "win", "lose", "GUILTY", "NOT_GUILTY", action names). ' +
    'Never add stage directions such as *sighs* or (looks away).'
  );
}
