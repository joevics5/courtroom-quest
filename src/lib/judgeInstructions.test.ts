import { afterEach, describe, expect, it } from 'vitest';
import i18n, { setLanguage } from '../i18n';
import type { TrialPhase } from './trialConfig';
import { getJudgeInstructionForPhase, judgeInstructionSpec, spokenCounselName } from './judgeInstructions';

const phase = (name: string) => ({ name, category: 'trial' } as unknown as TrialPhase);
const say = (name: string, extra: { witnessNumber?: number; defenseName?: string; prosecutorName?: string } = {}) =>
  getJudgeInstructionForPhase({ prosecutorName: 'Attorney Dana Cole', defenseName: 'Attorney Grace Okafor', nextPhase: phase(name), ...extra });

afterEach(async () => { await setLanguage('en'); });

describe('judge instructions in English (unchanged wording)', () => {
  it('addresses counsel by name for the openings, the defense cross-examination and the defense closing', () => {
    expect(say('Opening Statement - Prosecution')).toBe('Attorney Dana Cole, you may proceed with your opening statement.');
    expect(say('Opening Statement - Defense')).toBe('Attorney Grace Okafor, you may proceed with your opening statement.');
    expect(say('Prosecution Witness 1 - Cross-Examination')).toBe('Attorney Grace Okafor, you may proceed with cross-examination.');
    expect(say('Closing Statement - Defense')).toBe('Attorney Grace Okafor, you may proceed with your closing argument.');
  });

  it('calls the witnesses in order, for both sides', () => {
    expect(say('Prosecution Witness 1 - Direct Examination', { witnessNumber: 1 })).toBe('Prosecution, you may call your first witness.');
    expect(say('Prosecution Witness 2 - Direct Examination', { witnessNumber: 2 })).toBe('Prosecution, you may call your second witness.');
    expect(say('Prosecution Witness 3 - Direct Examination', { witnessNumber: 3 })).toBe('Prosecution, you may call your third witness.');
    expect(say('Prosecution Witness 4 - Direct Examination', { witnessNumber: 4 })).toBe('Prosecution, you may call your witness.');
    expect(say('Defense Witness 1 - Direct Examination', { witnessNumber: 1 })).toBe('Defense, you may call your first witness.');
    expect(say('Defense Witness 2 - Direct Examination', { witnessNumber: 2 })).toBe('Defense, you may call your second witness.');
    expect(say('Defense Witness 3 - Direct Examination', { witnessNumber: 3 })).toBe('Defense, you may call your third witness.');
    expect(say('Defense Witness 5 - Direct Examination', { witnessNumber: 5 })).toBe('Defense, you may call your witness.');
  });

  it('has the remaining lines', () => {
    expect(say('Defense Witness 1 - Cross-Examination')).toBe('Prosecution, you may proceed with cross-examination.');
    expect(say('Prosecution Witness 1 - Redirect')).toBe('Prosecution, do you wish to redirect?');
    expect(say('Defense Witness 1 - Redirect')).toBe('Defense, do you wish to redirect?');
    expect(say('Closing Statement - Prosecution')).toBe('Prosecution, you may proceed with your closing argument.');
    expect(say('Something else')).toBe('Counsel, you may proceed.');
  });

  it('keeps apostrophes and drops a "(Division)" ending from the name', () => {
    expect(say('Opening Statement - Defense', { defenseName: "Attorney Pat O'Brien (Criminal Division)" }))
      .toBe("Attorney Pat O'Brien, you may proceed with your opening statement.");
  });

  it('says "Defense" when there is no defense counsel name', () => {
    expect(getJudgeInstructionForPhase({ prosecutorName: 'A', nextPhase: phase('Closing Statement - Defense') }))
      .toBe('Defense, you may proceed with your closing argument.');
  });
});

describe('judge instructions in Spanish and Italian', () => {
  it('speaks Spanish, with just the counsel name (no English title)', async () => {
    await setLanguage('es');
    expect(say('Opening Statement - Prosecution', { prosecutorName: 'District Attorney Lisa Chang' })).toBe('Lisa Chang, puede proceder con su alegato de apertura.');
    expect(say('Prosecution Witness 2 - Direct Examination', { witnessNumber: 2 })).toBe('Fiscalía, puede llamar a su segundo testigo.');
    expect(say('Defense Witness 1 - Direct Examination', { witnessNumber: 1 })).toBe('Defensa, puede llamar a su primer testigo.');
    expect(say('Prosecution Witness 1 - Cross-Examination')).toBe('Grace Okafor, puede proceder con el contrainterrogatorio.');
    expect(say('Defense Witness 1 - Redirect')).toBe('Defensa, ¿desea realizar un interrogatorio redirecto?');
    expect(say('Closing Statement - Prosecution')).toBe('Fiscalía, puede proceder con su alegato de clausura.');
    expect(say('Closing Statement - Defense', { defenseName: 'Junior Counsel Ana' })).toBe('Ana, puede proceder con su alegato de clausura.');
    expect(say('Something else')).toBe('Partes, pueden proceder.');
  });

  it('speaks Italian, with just the counsel name', async () => {
    await setLanguage('it');
    expect(say('Opening Statement - Defense', { defenseName: 'State Attorney Karen Foster' })).toBe('Karen Foster, può procedere con la sua esposizione introduttiva.');
    expect(say('Prosecution Witness 3 - Direct Examination', { witnessNumber: 3 })).toBe('Accusa, può chiamare il suo terzo testimone.');
    expect(say('Defense Witness 1 - Cross-Examination')).toBe('Accusa, può procedere con il controesame.');
    expect(say('Prosecution Witness 1 - Redirect')).toBe('Accusa, desidera procedere con il riesame?');
    expect(say('Closing Statement - Defense')).toBe('Grace Okafor, può procedere con la discussione finale.');
    expect(say('Something else')).toBe('Difensori, potete procedere.');
  });

  it('uses the word for Defense when there is no name', async () => {
    await setLanguage('es');
    expect(getJudgeInstructionForPhase({ prosecutorName: 'A', nextPhase: phase('Closing Statement - Defense') }))
      .toBe('Defensa, puede proceder con su alegato de clausura.');
  });
});

describe('the instruction as a key plus a name (what the recorded voice will use)', () => {
  it('picks the same line whatever the language', async () => {
    const ctx = { prosecutorName: 'Attorney Dana Cole', defenseName: 'Attorney Grace Okafor', nextPhase: phase('Opening Statement - Defense') };
    const en = judgeInstructionSpec(ctx);
    await setLanguage('es');
    expect(judgeInstructionSpec(ctx)).toEqual(en);
    expect(en).toEqual({ key: 'opening', name: 'Attorney Grace Okafor' });
    expect(judgeInstructionSpec({ ...ctx, nextPhase: phase('Closing Statement - Prosecution') })).toEqual({ key: 'closingProsecution' });
  });

  it('cleans names for speech: no title outside English, no division', () => {
    expect(spokenCounselName('Attorney Grace Okafor', 'en')).toBe('Attorney Grace Okafor');
    expect(spokenCounselName('Attorney Grace Okafor', 'es')).toBe('Grace Okafor');
    expect(spokenCounselName('Senior Advocate Ana Ruiz', 'it')).toBe('Ana Ruiz');
    expect(spokenCounselName('Grace Okafor (Civil Division)', 'it')).toBe('Grace Okafor');
    expect(spokenCounselName('xX_Slayer99', 'es')).toBe('xX_Slayer99');
  });
});
