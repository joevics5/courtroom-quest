import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeUtterance {
  text: string;
  pitch = 1;
  rate = 1;
  voice: unknown = null;
  lang = '';
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

let queue: FakeUtterance[] = [];
let voices: unknown[] = [];
const v = (name: string, lang: string, extra: object = {}) => ({ name, lang, voiceURI: name, localService: true, default: false, ...extra });
const synth = {
  speak: vi.fn((u: FakeUtterance) => void queue.push(u)),
  // like a real browser: cancelling makes the interrupted line report an error
  cancel: vi.fn(() => {
    const pending = queue;
    queue = [];
    pending.forEach(u => u.onerror?.());
  }),
  getVoices: (): unknown[] => voices,
  speaking: false,
  onvoiceschanged: null
};

async function load() {
  vi.resetModules();
  return await import('./speech');
}

describe('courtroom speech', () => {
  beforeEach(() => {
    queue = [];
    voices = [];
    synth.speak.mockClear();
    synth.cancel.mockClear();
    window.localStorage.clear();
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = FakeUtterance;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('stays silent outside the trial screens, but still releases whoever is waiting', async () => {
    const { speakAs, canSpeak } = await load();
    const onEnd = vi.fn();
    expect(canSpeak()).toBe(false);
    expect(speakAs('judge', 'Order in the court.', onEnd)).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('speaks inside a trial screen and reports when the line ends', async () => {
    const { speakAs, enterSpeechScope } = await load();
    enterSpeechScope();
    const onEnd = vi.fn();
    expect(speakAs('recorder', 'All rise.', onEnd)).toBe(true);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    queue[0].onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('muted: silent, releases the waiter, and the choice is remembered', async () => {
    const { speakAs, enterSpeechScope, setSpeechMuted, isSpeechMuted, canSpeak } = await load();
    enterSpeechScope();
    setSpeechMuted(true);
    expect(isSpeechMuted()).toBe(true);
    expect(canSpeak()).toBe(false);
    const onEnd = vi.fn();
    expect(speakAs('judge', 'Silence.', onEnd)).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('cq_speech_muted')).toBe('1');

    const again = await load();
    expect(again.isSpeechMuted()).toBe(true);
    again.setSpeechMuted(false);
    expect(window.localStorage.getItem('cq_speech_muted')).toBe('0');
  });

  it('muting mid-line cuts the voice but lets the trial carry on', async () => {
    const { speakAs, enterSpeechScope, setSpeechMuted } = await load();
    enterSpeechScope();
    const onEnd = vi.fn();
    speakAs('judge', 'A long ruling.', onEnd);
    setSpeechMuted(true);
    expect(synth.cancel).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('tells subscribers when mute changes', async () => {
    const { setSpeechMuted, subscribeSpeechMuted } = await load();
    const seen = vi.fn();
    const off = subscribeSpeechMuted(seen);
    setSpeechMuted(true);
    setSpeechMuted(true); // no change, no notification
    setSpeechMuted(false);
    off();
    setSpeechMuted(true);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('stopSpeaking("discard") stops the voice without calling the waiter', async () => {
    const { speakAs, enterSpeechScope, stopSpeaking } = await load();
    enterSpeechScope();
    const onEnd = vi.fn();
    speakAs('recorder', 'All rise.', onEnd);
    stopSpeaking('discard');
    expect(synth.cancel).toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('leaving the trial screens stops the voice and drops what was waiting', async () => {
    const { speakAs, enterSpeechScope } = await load();
    const leave = enterSpeechScope();
    const onEnd = vi.fn();
    speakAs('judge', 'The court will now rise.', onEnd);
    leave();
    vi.runAllTimers();
    expect(synth.cancel).toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('moving from the pre-trial straight into the trial does not cut the trial\'s first line', async () => {
    const { speakAs, enterSpeechScope } = await load();
    const leavePreTrial = enterSpeechScope();
    leavePreTrial();
    enterSpeechScope(); // the trial screen appears in the same moment
    speakAs('judge', 'We begin.');
    vi.runAllTimers();
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it('leaving twice is harmless', async () => {
    const { enterSpeechScope, canSpeak } = await load();
    const a = enterSpeechScope();
    const b = enterSpeechScope();
    a();
    a();
    expect(canSpeak()).toBe(true);
    b();
    expect(canSpeak()).toBe(false);
  });

  it('stops counsel when it is no longer counsel\'s turn, without calling what was waiting on it', async () => {
    const { speakAs, enterSpeechScope, stopSpeakingRole } = await load();
    enterSpeechScope();
    const onEnd = vi.fn();
    speakAs('counsel', 'Members of the jury...', onEnd);
    stopSpeakingRole('counsel');
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('leaves the voice alone when the role asked to stop is not speaking', async () => {
    const { speakAs, enterSpeechScope, stopSpeakingRole } = await load();
    enterSpeechScope();
    speakAs('judge', 'Please be seated.');
    stopSpeakingRole('counsel');
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it('cuts counsel off as soon as the judge or anyone else starts speaking', async () => {
    const { speakAs, enterSpeechScope } = await load();
    enterSpeechScope();
    const counselEnd = vi.fn();
    speakAs('counsel', 'And therefore, Your Honor...', counselEnd);
    speakAs('judge', 'Thank you, counsel. Please be seated.');
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(counselEnd).not.toHaveBeenCalled();
    expect(queue.map(u => u.text)).toEqual(['Thank you, counsel. Please be seated.']);
  });

  describe('language and voice choice', () => {
    async function loadIn(lang: string) {
      window.localStorage.setItem('cq-lang', lang);
      const mod = await load();
      await (await import('../i18n')).i18nReady; // the chosen language loads asynchronously
      const { enterSpeechScope } = mod;
      enterSpeechScope();
      return mod;
    }

    it('uses only voices of the game language, never another language\'s', async () => {
      voices = [v('Alice', 'it-IT'), v('Daniel', 'en-GB'), v('Paulina', 'es-MX'), v('Jorge', 'es-ES')];
      const { speakAs } = await loadIn('es');
      speakAs('judge', 'Orden en la sala.');
      const u = queue[0] as FakeUtterance & { voice: { lang: string } };
      expect(u.voice.lang.startsWith('es')).toBe(true);
      expect(u.lang.startsWith('es')).toBe(true);
    });

    it('English players get English voices', async () => {
      voices = [v('Alice', 'it-IT'), v('Paulina', 'es-MX'), v('Daniel', 'en-GB')];
      const { speakAs } = await loadIn('en');
      speakAs('judge', 'Order in the court.');
      expect((queue[0] as FakeUtterance & { voice: { name: string } }).voice.name).toBe('Daniel');
    });

    it('with no voice for the language it sets the language and lets the browser choose', async () => {
      voices = [v('Alice', 'it-IT'), v('Daniel', 'en-GB')];
      const { speakAs } = await loadIn('es');
      speakAs('judge', 'Orden en la sala.');
      const u = queue[0] as FakeUtterance;
      expect(u.voice).toBeNull();
      expect(u.lang.startsWith('es')).toBe(true);
    });

    it('uses the player\'s pick, and falls back to automatic when it is no longer installed', async () => {
      voices = [v('Paulina', 'es-MX'), v('Jorge', 'es-ES')];
      const { speakAs, setPreferredVoiceURI } = await loadIn('es');
      setPreferredVoiceURI('Jorge');
      speakAs('witness', 'Sí.');
      expect((queue[0] as FakeUtterance & { voice: { name: string } }).voice.name).toBe('Jorge');
      queue = [];
      setPreferredVoiceURI('Gone');
      speakAs('witness', 'Sí.');
      expect((queue[0] as FakeUtterance & { voice: { lang: string } }).voice.lang.startsWith('es')).toBe(true);
    });

    it('never offers a pick from another language', async () => {
      voices = [v('Alice', 'it-IT'), v('Paulina', 'es-MX')];
      const { getVoiceOptions, setPreferredVoiceURI, speakAs } = await loadIn('es');
      expect(getVoiceOptions().map(o => o.name)).toEqual(['Paulina']);
      setPreferredVoiceURI('Alice');
      speakAs('judge', 'Orden.');
      expect((queue[0] as FakeUtterance & { voice: { name: string } }).voice.name).toBe('Paulina');
    });
  });
});
