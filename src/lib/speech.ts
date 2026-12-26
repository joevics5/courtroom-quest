/**
 * Gives each courtroom role its own distinct voice for text-to-speech,
 * using the browser's native SpeechSynthesis API (same one used for
 * mic input's counterpart — no external TTS vendor, no cost).
 *
 * Browsers vary wildly in how many voices they expose (some phones have
 * only 1-2). So every role always gets a different pitch/rate combo
 * regardless of voice count, and additionally picks a genuinely
 * different SpeechSynthesisVoice when more than one is available, for
 * real timbre distinction on top of the pitch/rate difference.
 *
 * Language: voices are always matched to the game's current language (taken from
 * src/i18n/languages.ts, so a new language needs no change here). Only voices of that language
 * are used; the player can pick one in Settings; with none installed the browser's own default
 * for that language is used.
 */

import { currentLocale } from '../i18n';

export type VoiceRole = 'judge' | 'counsel' | 'witness' | 'recorder';

// ---------------------------------------------------------------------------
// Where and whether the courtroom may speak
//
//  * Scope: voice is only allowed while a trial or pre-trial screen is on screen. Those
//    screens call enterSpeechScope() when they appear; leaving them stops the voice at once.
//    Anywhere else (home, investigation, ...) speakAs stays silent.
//  * Mute: a player switch, remembered between visits, available on both screens.
// ---------------------------------------------------------------------------

const MUTE_KEY = 'cq_speech_muted';
let scopes = 0;
let muted = readMuted();
const muteListeners = new Set<() => void>();
/** Utterances currently queued or playing. */
const live = new Set<SpeechSynthesisUtterance>();
/** Which voice each live utterance belongs to, so one role's lines can be stopped without touching the others. */
const roleOf = new WeakMap<SpeechSynthesisUtterance, VoiceRole>();

function readMuted(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function speechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechMuted(): boolean {
  return muted;
}

export function subscribeSpeechMuted(listener: () => void): () => void {
  muteListeners.add(listener);
  return () => muteListeners.delete(listener);
}

export function setSpeechMuted(next: boolean): void {
  if (next === muted) return;
  muted = next;
  try {
    window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  } catch {
    /* private mode: the choice just lasts for this visit */
  }
  // Muting cuts the current line. Anything waiting for it to end is released, so the trial moves on.
  if (next) stopSpeaking('finish');
  muteListeners.forEach(l => l());
}

/** True if speakAs would really speak right now (a trial screen is open, not muted, speech exists). */
export function canSpeak(): boolean {
  return scopes > 0 && !muted && speechAvailable();
}

/**
 * Stops the voice.
 *  - 'discard' (default): the screen is going away or the player acted; nothing waiting on the
 *    line is called.
 *  - 'finish': stop the line but let whatever was waiting for it to end carry on.
 */
export function stopSpeaking(mode: 'discard' | 'finish' = 'discard'): void {
  if (!speechAvailable()) return;
  if (mode === 'discard') {
    live.forEach(u => {
      u.onend = null;
      u.onerror = null;
    });
  }
  window.speechSynthesis.cancel();
  if (mode === 'discard') live.clear();
}

/**
 * Stops everything that `role` is saying (or has queued), e.g. counsel's statement once it is no
 * longer counsel's turn. Nothing waiting on those lines is called. The browser can only clear its
 * whole queue at once, so lines of other roles that were queued at that moment are released as
 * finished rather than replayed.
 */
export function stopSpeakingRole(role: VoiceRole): void {
  if (!speechAvailable()) return;
  const mine = [...live].filter(u => roleOf.get(u) === role);
  if (mine.length === 0) return;
  mine.forEach(u => {
    u.onend = null;
    u.onerror = null;
    live.delete(u);
  });
  window.speechSynthesis.cancel();
}

/**
 * Call when a trial or pre-trial screen appears; call the returned function when it goes.
 * When the last such screen leaves, the voice stops.
 */
export function enterSpeechScope(): () => void {
  scopes += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scopes = Math.max(0, scopes - 1);
    // Next tick, so moving from pre-trial straight into the trial doesn't cut the trial's first line.
    setTimeout(() => {
      if (scopes === 0) stopSpeaking('discard');
    }, 0);
  };
}


let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesVersion = 0;
const voiceListeners = new Set<() => void>();

function notifyVoices() {
  voicesVersion += 1;
  voiceListeners.forEach(l => l());
}

function refreshVoices() {
  if (speechAvailable()) {
    cachedVoices = window.speechSynthesis.getVoices();
    notifyVoices();
  }
}

if (speechAvailable()) {
  cachedVoices = window.speechSynthesis.getVoices();
  // Voices often load asynchronously after page load in Chrome.
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}

/** For useSyncExternalStore: changes whenever the installed voices or the player's voice choice change. */
export function subscribeVoices(listener: () => void): () => void {
  voiceListeners.add(listener);
  return () => voiceListeners.delete(listener);
}
export function getVoicesVersion(): number {
  return voicesVersion;
}

// ---------------------------------------------------------------------------
// Language and voice choice
// ---------------------------------------------------------------------------

const norm = (tag: string) => tag.replace(/_/g, '-').toLowerCase();
const baseOf = (tag: string) => norm(tag).split('-')[0];

/**
 * The speech language tag for the game's current language, e.g. 'es-419'. A language without a
 * region ('en') borrows the browser's region when it is the same language ('en-NG'), so players
 * hear and are heard in their own accent.
 */
export function speechTag(): string {
  const tag = currentLocale();
  if (tag.includes('-')) return tag;
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  return nav && baseOf(nav) === baseOf(tag) ? nav : tag;
}

interface RankedVoice {
  voice: SpeechSynthesisVoice;
  /** How well the voice's region matches (exact tag, or the browser's own region). */
  tier: number;
  score: number;
}

/** Installed voices in the given language, best first. */
function rankVoices(tag: string): RankedVoice[] {
  const base = baseOf(tag);
  const want = norm(tag);
  const nav = typeof navigator !== 'undefined' && navigator.language ? norm(navigator.language) : '';
  return cachedVoices
    .filter(v => v.lang && baseOf(v.lang) === base)
    .map(voice => {
      const l = norm(voice.lang);
      const tier = l === want ? 100 : nav && baseOf(nav) === base && l === nav ? 60 : 0;
      return { voice, tier, score: tier + (voice.localService ? 5 : 0) + (voice.default ? 3 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name) || a.voice.voiceURI.localeCompare(b.voice.voiceURI));
}

/** What the Settings voice picker lists: this language's installed voices, best first. */
export function getVoiceOptions(): { uri: string; name: string; lang: string }[] {
  return rankVoices(speechTag()).map(({ voice }) => ({ uri: voice.voiceURI, name: voice.name, lang: voice.lang }));
}

const VOICE_KEY_PREFIX = 'cq_voice_';

/** The voice this player picked for the current language, or null for automatic. */
export function getPreferredVoiceURI(): string | null {
  try {
    return window.localStorage.getItem(VOICE_KEY_PREFIX + baseOf(speechTag()));
  } catch {
    return null;
  }
}

/** Remember a voice for the current language (null goes back to automatic). */
export function setPreferredVoiceURI(uri: string | null): void {
  try {
    const key = VOICE_KEY_PREFIX + baseOf(speechTag());
    if (uri) window.localStorage.setItem(key, uri);
    else window.localStorage.removeItem(key);
  } catch {
    /* private mode: the choice just lasts for this visit */
  }
  notifyVoices();
}

/**
 * The voice for a role, or null to let the browser use its own default for the language.
 * Order: the player's pick (if still installed and in this language) -> automatic, spreading the
 * roles over the best-matching voices of the language.
 */
function pickVoice(role: VoiceRole, tag: string): SpeechSynthesisVoice | null {
  const ranked = rankVoices(tag);
  if (ranked.length === 0) return null;

  // The player's pick is for the game's language; a line read out in another language uses automatic voices.
  const saved = baseOf(tag) === baseOf(speechTag()) ? getPreferredVoiceURI() : null;
  const chosen = saved ? ranked.find(r => r.voice.voiceURI === saved) : undefined;
  if (chosen) return chosen.voice;

  // Keep the roles in the same accent when there are enough voices of it, otherwise use them all.
  const topTier = ranked[0].tier;
  const sameRegion = ranked.filter(r => r.tier === topTier);
  const pool = sameRegion.length >= 2 ? sameRegion : ranked;
  return pool[ROLE_VOICE_CONFIG[role].voiceIndex % pool.length].voice;
}

const ROLE_VOICE_CONFIG: Record<VoiceRole, { pitch: number; rate: number; voiceIndex: number }> = {
  judge: { pitch: 0.75, rate: 0.88, voiceIndex: 0 },       // deep, deliberate, authoritative
  counsel: { pitch: 1.1, rate: 1.05, voiceIndex: 1 },      // sharper, faster — the opposing AI counsel
  witness: { pitch: 1.0, rate: 0.95, voiceIndex: 2 },      // neutral, natural pace
  recorder: { pitch: 0.92, rate: 1.08, voiceIndex: 3 }     // brisk, procedural — bailiff / court recorder
};

/** Builds an utterance for a role in the game's language. */
function buildUtterance(role: VoiceRole, text: string, lang?: string): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text);
  const config = ROLE_VOICE_CONFIG[role];
  utterance.pitch = config.pitch;
  utterance.rate = config.rate;
  const tag = lang || speechTag();
  const voice = pickVoice(role, tag);
  if (voice) utterance.voice = voice;
  // With no voice for the language, the lang alone makes the browser choose its default for it.
  utterance.lang = voice ? voice.lang : tag;
  return utterance;
}

/** Plays a sample line in the courtroom voice for a role (for the Settings voice picker). */
export function previewVoice(text: string, role: VoiceRole = 'judge'): boolean {
  if (!speechAvailable() || !text.trim()) return false;
  stopSpeaking('discard');
  window.speechSynthesis.speak(buildUtterance(role, text));
  return true;
}

/**
 * Speaks `text` in the role's voice. Returns true if it is really speaking.
 * When it is not (muted, outside a trial screen, no speech support, empty text) `onEnd` is
 * called straight away so anything waiting on "speech finished" never hangs.
 */
export function speakAs(role: VoiceRole, text: string, onEnd?: () => void, lang?: string): boolean {
  if (!canSpeak() || !text?.trim()) {
    onEnd?.();
    return false;
  }

  // Counsel only talks while it is counsel's turn: as soon as anyone else (judge, bailiff, witness)
  // starts speaking, whatever counsel was still reading out is cut off.
  if (role !== 'counsel') stopSpeakingRole('counsel');

  // `lang` is for a line that is in another language than the game's (the other player's, not yet translated).
  const utterance = buildUtterance(role, text, lang);
  roleOf.set(utterance, role);

  // 'error' fires instead of 'end' if speech gets interrupted/blocked (tab backgrounded,
  // autoplay blocked, or stopped by the player): still release whoever is waiting.
  const finish = () => {
    live.delete(utterance);
    onEnd?.();
  };
  utterance.onend = finish;
  utterance.onerror = finish;

  live.add(utterance);
  window.speechSynthesis.speak(utterance);
  return true;
}
