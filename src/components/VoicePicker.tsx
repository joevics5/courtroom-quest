import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Play } from 'lucide-react';
import { getLanguage } from '../i18n/languages';
import {
  getPreferredVoiceURI,
  getVoiceOptions,
  getVoicesVersion,
  previewVoice,
  setPreferredVoiceURI,
  subscribeVoices
} from '../lib/speech';

/**
 * Lets the player pick which of this device's voices speaks the courtroom, for the game's
 * current language. "Automatic" matches voices to the language and gives each role its own.
 */
export default function VoicePicker() {
  const { t, i18n } = useTranslation();
  // Re-render when the device finishes loading voices or the choice changes.
  useSyncExternalStore(subscribeVoices, getVoicesVersion, () => 0);

  const code = i18n.resolvedLanguage || i18n.language;
  const languageName = getLanguage(code)?.nativeName ?? code;
  const options = getVoiceOptions();
  const saved = getPreferredVoiceURI();
  const value = saved && options.some(o => o.uri === saved) ? saved : '';

  return (
    <div>
      <p className="text-sm text-white/60 mb-3">{t('settings.voice.hint', { language: languageName })}</p>
      {options.length === 0 ? (
        <p className="text-sm text-amber-300/90">{t('settings.voice.none', { language: languageName })}</p>
      ) : (
        <div className="flex gap-2">
          <select
            value={value}
            onChange={e => setPreferredVoiceURI(e.target.value || null)}
            aria-label={t('settings.voice.heading')}
            className="flex-1 min-w-0 rounded-lg bg-black/40 border border-white/20 text-white p-2 text-sm"
          >
            <option value="">{t('settings.voice.auto')}</option>
            {options.map(o => (
              <option key={o.uri} value={o.uri}>
                {o.name} ({o.lang})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => previewVoice(t('settings.voice.sample'))}
            aria-label={t('settings.voice.test')}
            title={t('settings.voice.test')}
            className="shrink-0 rounded-lg border border-white/20 px-3 text-white hover:bg-white/10"
          >
            <Play className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
