import { describe, it, expect, vi } from 'vitest';
import { setLanguage } from '../i18n';
import { targetLanguage } from './caseTranslations';

vi.mock('./supabase', () => ({ supabase: {} }));

describe('the code case translations are read with', () => {
  it('is the saved language code, not the regional locale (es, not es-419)', async () => {
    for (const code of ['es', 'it', 'pt', 'fr']) {
      await setLanguage(code);
      expect(targetLanguage()).toBe(code);
    }
    await setLanguage('en');
    expect(targetLanguage()).toBeNull();
  });
});
