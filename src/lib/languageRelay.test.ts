import { describe, expect, it } from 'vitest';
import type { TrialEvent } from '../types';
import { isTranslatable, LanguageRelay, languageKey, parseSideLanguage, sameLanguage, translateVerdictText } from './languageRelay';

/**
 * A courtroom with two players on two screens, one shared list of trial lines, one shared table of translations
 * and a fake translator that writes "[to] text". Each player runs the same relay the real courtroom uses.
 */
function world(opts: { translatorWorks?: () => boolean } = {}) {
  const events: TrialEvent[] = [];
  const translations = new Map<string, string>(); // `${eventId}|${lang}`
  const state: Record<string, any> = { languageProsecution: 'it', languageDefense: 'es' };
  const aiCalls: { text: string; from: string; to: string }[] = [];
  let clock = 0;
  let n = 0;
  // hold() makes every translation wait until release(): a slow AI
  let gate: Promise<void> = Promise.resolve();
  let open: () => void = () => {};

  const translate = async (text: string, from: string, to: string) => {
    aiCalls.push({ text, from, to });
    await gate;
    if (opts.translatorWorks && !opts.translatorWorks()) return null;
    return `[${to}] ${text}`;
  };

  function player(userId: string, side: 'prosecution' | 'defense', language: string, other: 'prosecution' | 'defense') {
    let lang = language;
    state[languageKey(side)] = lang;
    const relay = new LanguageRelay({
      myUserId: userId,
      getMyLang: () => lang,
      getOtherLang: () => parseSideLanguage(state, other),
      translate,
      loadTranslations: async l => new Map([...translations].filter(([k]) => k.endsWith(`|${l}`)).map(([k, v]) => [k.split('|')[0], v] as [string, string])),
      saveTranslation: async (id, l, c) => { if (!translations.has(`${id}|${l}`)) translations.set(`${id}|${l}`, c); },
      now: () => clock,
      graceMs: 2500,
      giveUpMs: 15000
    });
    const screen = new Map<string, TrialEvent>(); // what this player sees, by line id
    const spoken: { content: string; lang?: string }[] = [];
    const known = new Set<string>();

    return {
      relay, screen, spoken,
      setLanguage(l: string) { lang = l; state[languageKey(side)] = l; },
      /** Like addTrialEvent in the courtroom: write the line, show it, translate it for the other player (not awaited). */
      write(content: string, eventType: TrialEvent['event_type'] = 'witness_examination', extra: Record<string, any> = {}) {
        const e: TrialEvent = { id: `e${++n}`, session_id: 's', event_type: eventType, speaker_role: side, content, timestamp: '', metadata: relay.stamp({ by: userId, ...extra }) };
        events.push(e); known.add(e.id); screen.set(e.id, e);
        return { event: e, translating: relay.translateOutgoing(e) };
      },
      /** Like one round of the courtroom's 2-second sync. */
      async poll() {
        const fresh = events.filter(e => !known.has(e.id));
        fresh.forEach(e => known.add(e.id));
        const remote = fresh.filter(e => e.metadata.by !== userId);
        const got = await relay.receive(remote);
        got.events.forEach(e => screen.set(e.id, e));
        got.speakNow.forEach(e => spoken.push({ content: e.content }));
        const r = await relay.refreshPending();
        r.translated.forEach(e => { screen.set(e.id, e); spoken.push({ content: e.content }); });
        r.gaveUp.forEach(e => { screen.set(e.id, e); spoken.push({ content: e.content, lang: e.metadata.lang }); });
      },
      text: (e: TrialEvent) => screen.get(e.id)?.content
    };
  }
  const hold = () => { gate = new Promise<void>(res => { open = res; }); };
  const release = () => open();
  return { events, translations, state, aiCalls, hold, release, advance: (ms: number) => { clock += ms; }, player };
}

describe('two players, two languages', () => {
  it('each player sees every line in their own language', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense'); // Italian
    const beto = w.player('u2', 'defense', 'es', 'prosecution'); // Spanish

    const q = ana.write('Dove si trovava la sera del 5 maggio?');
    await q.translating;
    await beto.poll();
    expect(ana.text(q.event)).toBe('Dove si trovava la sera del 5 maggio?'); // the author keeps their own words
    expect(beto.text(q.event)).toBe('[es] Dove si trovava la sera del 5 maggio?');
    expect(beto.spoken).toEqual([{ content: '[es] Dove si trovava la sera del 5 maggio?' }]);

    const obj = beto.write('Me opongo: pregunta sugestiva', 'objection');
    await obj.translating;
    await ana.poll();
    expect(ana.text(obj.event)).toBe('[it] Me opongo: pregunta sugestiva');
    expect(beto.text(obj.event)).toBe('Me opongo: pregunta sugestiva');
    expect(ana.spoken).toEqual([{ content: '[it] Me opongo: pregunta sugestiva' }]);
  });

  it('shows the original at once while the translation is on its way, then swaps it', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');

    w.hold(); // the AI is slow this time
    const q = ana.write('Ha visto l\'imputato?');
    await beto.poll(); // Ana's screen has not finished translating yet
    expect(beto.text(q.event)).toBe("Ha visto l'imputato?");
    expect(beto.screen.get(q.event.id)!.metadata.translating).toBe(true);
    expect(beto.spoken).toEqual([]); // nothing is read out in the wrong language

    w.release();
    await q.translating;
    await beto.poll();
    expect(beto.text(q.event)).toBe("[es] Ha visto l'imputato?");
    expect(beto.screen.get(q.event.id)!.metadata.translating).toBeUndefined();
    expect(beto.spoken).toEqual([{ content: "[es] Ha visto l'imputato?" }]);
    expect(w.aiCalls).toHaveLength(1); // translated once, not once per screen
  });

  it('translates the line itself when the writing screen never delivers', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    // Ana's screen wrote the line but her translation call never ran (closed tab, lost connection)
    const e: TrialEvent = { id: 'lost', session_id: 's', event_type: 'witness_examination', speaker_role: 'prosecution', content: 'Dov\'era?', timestamp: '', metadata: ana.relay.stamp({ by: 'u1' }) };
    w.events.push(e);

    await beto.poll();
    expect(beto.text(e)).toBe("Dov'era?");
    w.advance(2000);
    await beto.poll();
    expect(beto.text(e)).toBe("Dov'era?"); // still inside the grace period
    w.advance(1000);
    await beto.poll();
    expect(beto.text(e)).toBe("[es] Dov'era?");
    expect(w.translations.get('lost|es')).toBe("[es] Dov'era?"); // saved for anyone who looks later
  });

  it('keeps the original and reads it out in its own language when no translation can be made', async () => {
    const w = world({ translatorWorks: () => false });
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    const q = ana.write('Conosce la vittima?');
    await q.translating;
    await beto.poll();
    for (let i = 0; i < 8; i++) { w.advance(3000); await beto.poll(); }
    expect(beto.text(q.event)).toBe('Conosce la vittima?');
    expect(beto.screen.get(q.event.id)!.metadata.translating).toBeUndefined();
    expect(beto.spoken).toEqual([{ content: 'Conosce la vittima?', lang: 'it' }]);
  });

  it('makes no translation at all when both players use the same language', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'es', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    const q = ana.write('¿Dónde estaba?');
    await q.translating;
    await beto.poll();
    expect(beto.text(q.event)).toBe('¿Dónde estaba?');
    expect(beto.spoken).toEqual([{ content: '¿Dónde estaba?' }]);
    expect(w.aiCalls).toHaveLength(0);
  });

  it('does nothing until the other player\'s language is known', async () => {
    const w = world();
    delete w.state.languageDefense;
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const q = ana.write('Buongiorno');
    await q.translating;
    expect(w.aiCalls).toHaveLength(0);
  });

  it('never translates the name of a witness being called, or a line marked noTranslate', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    const call = ana.write('Giulia Bianchi', 'witness_call');
    const marked = ana.write('Esibita la prova A', 'evidence_submission', { noTranslate: true });
    await call.translating; await marked.translating;
    await beto.poll();
    expect(beto.text(call.event)).toBe('Giulia Bianchi');
    expect(beto.text(marked.event)).toBe('Esibita la prova A');
    expect(w.aiCalls).toHaveLength(0);
  });

  it('follows a player who changes language in the middle of the trial', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    const first = ana.write('Prima domanda');
    await first.translating;
    ana.setLanguage('en'); // Ana switches to English
    const second = ana.write('Second question');
    await second.translating;
    await beto.poll();
    expect(beto.text(first.event)).toBe('[es] Prima domanda');
    expect(beto.text(second.event)).toBe('[es] Second question');
    expect(w.aiCalls.map(c => c.from)).toEqual(['it', 'en']);

    // and a line Beto writes is now translated into English for Ana
    const reply = beto.write('Objeción');
    await reply.translating;
    await ana.poll();
    expect(ana.text(reply.event)).toBe('[en] Objeción');
  });

  it('a long exchange stays in each player\'s language, and the AI is called once per line', async () => {
    const w = world();
    const ana = w.player('u1', 'prosecution', 'it', 'defense');
    const beto = w.player('u2', 'defense', 'es', 'prosecution');
    const lines: { by: 'ana' | 'beto'; text: string }[] = [
      { by: 'ana', text: 'Domanda 1' }, { by: 'beto', text: 'Pregunta 2' }, { by: 'ana', text: 'Domanda 3' },
      { by: 'beto', text: 'Pregunta 4' }, { by: 'ana', text: 'Domanda 5' }
    ];
    const made: TrialEvent[] = [];
    for (const l of lines) {
      const w1 = (l.by === 'ana' ? ana : beto).write(l.text);
      await w1.translating;
      made.push(w1.event);
      await ana.poll(); await beto.poll();
    }
    for (const e of made) {
      const byAna = e.metadata.by === 'u1';
      expect(ana.text(e)).toBe(byAna ? e.content : `[it] ${e.content}`);
      expect(beto.text(e)).toBe(byAna ? `[es] ${e.content}` : e.content);
    }
    expect(w.aiCalls).toHaveLength(5);
  });
});

describe('relay helpers', () => {
  it('reads each side\'s published language and rejects junk', () => {
    expect(parseSideLanguage({ languageProsecution: 'it' }, 'prosecution')).toBe('it');
    expect(parseSideLanguage({ languageDefense: 'es-419' }, 'defense')).toBe('es-419');
    expect(parseSideLanguage({ languageDefense: 'DROP TABLE' }, 'defense')).toBeNull();
    expect(parseSideLanguage({}, 'defense')).toBeNull();
    expect(parseSideLanguage(null, 'prosecution')).toBeNull();
  });
  it('compares languages by their main part', () => {
    expect(sameLanguage('es', 'es-419')).toBe(true);
    expect(sameLanguage('it', 'es')).toBe(false);
  });
  it('knows which lines carry words', () => {
    expect(isTranslatable({ event_type: 'ruling', content: 'Accolta', metadata: {} })).toBe(true);
    expect(isTranslatable({ event_type: 'ruling', content: '  ', metadata: {} })).toBe(false);
    expect(isTranslatable({ event_type: 'witness_call', content: 'Mario', metadata: {} })).toBe(false);
  });
});

describe('the verdict, for the player who did not run the deliberation', () => {
  const verdict = { outcome: 'win', reasoning: 'La Corte ritiene provata la colpevolezza.', evidence_cited: ['Prova A'], missed_opportunities: ['Non ha contestato l\'orario.'] };
  const fake = async (text: string, _from: string, to: string) => `[${to}] ${text}`;

  it('is translated into the reader\'s language: reasoning, evidence cited and missed opportunities', async () => {
    const out = await translateVerdictText(verdict, 'it', 'es', fake);
    expect(out.reasoning).toBe('[es] La Corte ritiene provata la colpevolezza.');
    expect(out.evidence_cited).toEqual(['[es] Prova A']);
    expect(out.missed_opportunities).toEqual(["[es] Non ha contestato l'orario."]);
    expect(out.outcome).toBe('win'); // the result itself never changes
  });
  it('is left alone when both players use the same language', async () => {
    let calls = 0;
    const out = await translateVerdictText(verdict, 'es', 'es-419', async t => { calls++; return t; });
    expect(out).toBe(verdict);
    expect(calls).toBe(0);
  });
  it('keeps any part that cannot be translated', async () => {
    const flaky = async (text: string) => (text.startsWith('La Corte') ? null : `[es] ${text}`);
    const out = await translateVerdictText(verdict, 'it', 'es', flaky);
    expect(out.reasoning).toBe('La Corte ritiene provata la colpevolezza.');
    expect(out.evidence_cited).toEqual(['[es] Prova A']);
  });
  it('survives a translator that throws', async () => {
    const out = await translateVerdictText(verdict, 'it', 'es', async () => { throw new Error('offline'); });
    expect(out.reasoning).toBe(verdict.reasoning);
  });
});
