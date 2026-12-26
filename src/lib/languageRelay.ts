/**
 * Two players, two languages, one courtroom.
 *
 * A trial line (question, witness answer, ruling, statement...) is saved once, in the language of the screen
 * that wrote it, and stamped with that language (metadata.lang). When the other player uses a different
 * language, the writing screen also translates the line into theirs and saves it in trial_event_translations.
 * The other screen shows the version in its own language, and reads that out loud.
 *
 * If the translation is not there yet, the other screen shows the original straight away (marked
 * metadata.translating) so nobody is kept waiting to object, and swaps it for the translation when it arrives.
 * If the writing screen never delivers one, the reading screen translates the line itself after a short grace
 * period. If that fails too, the original stays and is read out in ITS language.
 *
 * Plain logic with injected network calls, so the whole thing can be tested with two simulated players.
 */
import type { TrialEvent } from '../types';
import { getLanguage } from '../i18n/languages';

type Side = 'prosecution' | 'defense';

// ---- which language each player is using (published in the session, one key per side) ----

export const languageKey = (side: Side) => (side === 'prosecution' ? 'languageProsecution' : 'languageDefense');

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export function parseSideLanguage(state: Record<string, any> | null | undefined, side: Side): string | null {
  const raw = state?.[languageKey(side)];
  return typeof raw === 'string' && LANG_RE.test(raw) ? raw : null;
}

export const baseLanguage = (lang: string) => lang.toLowerCase().split('-')[0];
export const sameLanguage = (a: string, b: string) => baseLanguage(a) === baseLanguage(b);

// ---- which lines are translated ----

/** A line with words in it. The name of a witness being called, and lines marked noTranslate, are left alone. */
export function isTranslatable(event: Pick<TrialEvent, 'event_type' | 'content' | 'metadata'>): boolean {
  if (!event.content?.trim()) return false;
  if (event.event_type === 'witness_call') return false;
  if (event.metadata?.noTranslate) return false;
  return true;
}

const withTranslation = (event: TrialEvent, content: string): TrialEvent => {
  const { translating: _t, ...rest } = event.metadata ?? {};
  return { ...event, content, metadata: { ...rest, translated: true, originalContent: event.content } };
};
const markPending = (event: TrialEvent): TrialEvent => ({ ...event, metadata: { ...event.metadata, translating: true } });
const clearPending = (event: TrialEvent): TrialEvent => {
  const { translating: _t, ...rest } = event.metadata ?? {};
  return { ...event, metadata: rest };
};

// ---- the relay ----

export interface RelayDeps {
  myUserId: string | undefined;
  getMyLang: () => string;
  /** The other player's language, or null when it is not known (yet). */
  getOtherLang: () => string | null;
  translate: (text: string, from: string, to: string) => Promise<string | null>;
  /** Translations saved for this game in the given language: trial event id -> text. */
  loadTranslations: (lang: string) => Promise<Map<string, string>>;
  saveTranslation: (eventId: string, lang: string, content: string) => Promise<void>;
  now?: () => number;
  /** How long the reading screen waits for the writing screen's translation before doing it itself. */
  graceMs?: number;
  /** How long a line may stay untranslated before the original is accepted as it is. */
  giveUpMs?: number;
}

interface PendingEntry {
  event: TrialEvent;
  firstSeen: number;
  inflight: boolean;
  failures: number;
}

export interface Received {
  /** Every line given, in the same order: translated, or the original marked metadata.translating. */
  events: TrialEvent[];
  /** The lines that are ready to be read out loud now (already in this player's language). */
  speakNow: TrialEvent[];
}

export interface Refreshed {
  /** Lines whose translation has now arrived. */
  translated: TrialEvent[];
  /** Lines that could not be translated: shown (and read out) in their own language. */
  gaveUp: TrialEvent[];
}

export class LanguageRelay {
  private pending = new Map<string, PendingEntry>();
  constructor(private d: RelayDeps) {}

  private now() { return (this.d.now ?? Date.now)(); }
  private get grace() { return this.d.graceMs ?? 2500; }
  private get giveUp() { return this.d.giveUpMs ?? 15000; }

  // ---------- the screen that writes a line ----------

  /** Stamp for the metadata of every line this screen writes. */
  stamp(metadata: Record<string, any> = {}): Record<string, any> {
    return { ...metadata, lang: this.d.getMyLang() };
  }

  /** Translate a line this screen just wrote into the other player's language and save it. Never throws. */
  async translateOutgoing(event: TrialEvent): Promise<void> {
    const me = this.d.getMyLang();
    const other = this.d.getOtherLang();
    if (!other || sameLanguage(me, other) || !isTranslatable(event)) return;
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await this.d.translate(event.content, me, other).catch(() => null);
      if (!text) continue;
      try {
        await this.d.saveTranslation(event.id, other, text);
        return;
      } catch {
        /* try once more */
      }
    }
  }

  // ---------- the screen that reads a line ----------

  /** A line by the other player, in another language than mine. */
  needsTranslation(event: TrialEvent): boolean {
    const by = event.metadata?.by;
    if (!by || !this.d.myUserId || by === this.d.myUserId) return false;
    const lang = event.metadata?.lang;
    return typeof lang === 'string' && !sameLanguage(lang, this.d.getMyLang()) && isTranslatable(event);
  }

  /** Lines by the other player that have just arrived. */
  async receive(remote: TrialEvent[]): Promise<Received> {
    const needing = remote.filter(e => this.needsTranslation(e));
    let saved = new Map<string, string>();
    if (needing.length) saved = await this.d.loadTranslations(this.d.getMyLang()).catch(() => new Map<string, string>());

    const events: TrialEvent[] = [];
    const speakNow: TrialEvent[] = [];
    for (const e of remote) {
      if (!needing.includes(e)) {
        events.push(e);
        speakNow.push(e);
        continue;
      }
      const t = saved.get(e.id);
      if (t) {
        const done = withTranslation(e, t);
        events.push(done);
        speakNow.push(done);
      } else {
        this.pending.set(e.id, { event: e, firstSeen: this.now(), inflight: false, failures: 0 });
        events.push(markPending(e));
      }
    }
    return { events, speakNow };
  }

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  /** Check the lines still waiting for a translation. Call it on every poll. */
  async refreshPending(): Promise<Refreshed> {
    const translated: TrialEvent[] = [];
    const gaveUp: TrialEvent[] = [];
    if (!this.pending.size) return { translated, gaveUp };

    const me = this.d.getMyLang();
    const saved = await this.d.loadTranslations(me).catch(() => new Map<string, string>());
    const now = this.now();
    const mine: PendingEntry[] = [];

    for (const [id, entry] of [...this.pending]) {
      const t = saved.get(id);
      if (t) {
        translated.push(withTranslation(entry.event, t));
        this.pending.delete(id);
      } else if (now - entry.firstSeen >= this.giveUp) {
        gaveUp.push(clearPending(entry.event));
        this.pending.delete(id);
      } else if (now - entry.firstSeen >= this.grace && !entry.inflight) {
        entry.inflight = true;
        mine.push(entry);
      }
    }

    await Promise.all(mine.map(async entry => {
      const from = entry.event.metadata?.lang as string;
      const text = await this.d.translate(entry.event.content, from, me).catch(() => null);
      if (text) {
        await this.d.saveTranslation(entry.event.id, me, text).catch(() => {});
        if (this.pending.delete(entry.event.id)) translated.push(withTranslation(entry.event, text));
        return;
      }
      entry.inflight = false;
      entry.failures += 1;
      if (entry.failures >= 2 && this.pending.delete(entry.event.id)) gaveUp.push(clearPending(entry.event));
    }));

    return { translated, gaveUp };
  }

  reset() {
    this.pending.clear();
  }
}

// ---- the verdict ----

/**
 * The verdict is written once, by the screen that ran the deliberation, in that player's language. The other
 * player gets the written parts (the judge's reasoning, the missed opportunities, the evidence cited) in theirs.
 * A part that cannot be translated stays as it was written.
 */
export async function translateVerdictText<T extends { reasoning: string; evidence_cited?: string[]; missed_opportunities?: string[] }>(
  verdict: T,
  from: string,
  to: string,
  translate: (text: string, from: string, to: string) => Promise<string | null>
): Promise<T> {
  if (sameLanguage(from, to)) return verdict;
  const one = async (text: string) => (text?.trim() ? (await translate(text, from, to).catch(() => null)) ?? text : text);
  const [reasoning, cited, missed] = await Promise.all([
    one(verdict.reasoning),
    Promise.all((verdict.evidence_cited ?? []).map(one)),
    Promise.all((verdict.missed_opportunities ?? []).map(one))
  ]);
  return { ...verdict, reasoning, evidence_cited: cited, missed_opportunities: missed };
}

/** The name of a language for a screen that shows "translated from ...". */
export const languageLabel = (code: string) => getLanguage(code)?.nativeName ?? code;
