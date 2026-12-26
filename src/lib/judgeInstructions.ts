/**
 * Judge instructions
 * The standard line the judge speaks before each counsel action phase. The wording lives in the translation
 * files (judgeLines.*), so every player reads and hears it in their own language. Each instruction is a key plus
 * (sometimes) the counsel's name, so the same decision picks the recorded sentence for the judge's voice.
 */

import i18n from '../i18n';
import { LEVELS } from './levels';
import type { TrialPhase } from './trialConfig';

export interface JudgeInstructionContext {
  prosecutorName: string;
  defenseName?: string; // Optional, defaults to the word for "Defense" in the player's language
  nextPhase: TrialPhase;
  witnessNumber?: number; // For witness phases
}

/** Which line the judge says, and the name it is addressed to (only the lines that use a name have one). */
export interface JudgeInstructionSpec {
  /** A judgeLines.* key, e.g. 'opening' or 'callDefense_second'. */
  key: string;
  /** The counsel's name as stored (before cleaning for speech). */
  name?: string;
}

const TITLE_PREFIXES = ['District Attorney', 'State Attorney', 'Attorney', ...LEVELS.map(l => l.title)]
  .sort((a, b) => b.length - a.length);

/**
 * The name as the judge says it. A "(Division)" ending is dropped everywhere. In English the title stays
 * ("Attorney Grace Okafor"); in other languages the English title is dropped, so the judge says just
 * "Grace Okafor" instead of mixing English into a Spanish or Italian sentence.
 */
export function spokenCounselName(name: string, language: string = i18n.language): string {
  let out = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!language.toLowerCase().startsWith('en')) {
    for (const prefix of TITLE_PREFIXES) {
      if (out.toLowerCase().startsWith(prefix.toLowerCase() + ' ')) { out = out.slice(prefix.length).trim(); break; }
    }
  }
  return out;
}

const ordinal = (n?: number) => (n === 1 ? 'first' : n === 2 ? 'second' : n === 3 ? 'third' : 'other');

/** Decides which instruction the judge gives before a phase. */
export function judgeInstructionSpec(context: JudgeInstructionContext): JudgeInstructionSpec {
  const { prosecutorName, nextPhase, witnessNumber } = context;
  const defenseName = context.defenseName ?? i18n.t('roles.defense');
  const phaseName = nextPhase.name.toLowerCase();

  // Opening statements
  if (phaseName.includes('opening statement - prosecution')) return { key: 'opening', name: prosecutorName };
  if (phaseName.includes('opening statement - defense')) return { key: 'opening', name: defenseName };

  // Prosecution witness: called by the prosecution, cross-examined by the defense
  if (phaseName.includes('prosecution witness') && phaseName.includes('direct examination')) return { key: `callProsecution_${ordinal(witnessNumber)}` };
  if (phaseName.includes('prosecution witness') && phaseName.includes('cross-examination')) return { key: 'crossNamed', name: defenseName };

  // Defense witness: called by the defense, cross-examined by the prosecution
  if (phaseName.includes('defense witness') && phaseName.includes('direct examination')) return { key: `callDefense_${ordinal(witnessNumber)}` };
  if (phaseName.includes('defense witness') && phaseName.includes('cross-examination')) return { key: 'crossProsecution' };

  // Redirect
  if (phaseName.includes('prosecution witness') && phaseName.includes('redirect')) return { key: 'redirectProsecution' };
  if (phaseName.includes('defense witness') && phaseName.includes('redirect')) return { key: 'redirectDefense' };

  // Closing statements
  if (phaseName.includes('closing statement - prosecution')) return { key: 'closingProsecution' };
  if (phaseName.includes('closing statement - defense')) return { key: 'closingNamed', name: defenseName };

  return { key: 'fallback' };
}

/** The judge instruction for a phase, in the player's language. */
export function getJudgeInstructionForPhase(context: JudgeInstructionContext): string {
  const spec = judgeInstructionSpec(context);
  return i18n.t(`judgeLines.${spec.key}`, { name: spec.name ? spokenCounselName(spec.name) : '' });
}

/**
 * Check if a phase requires a judge instruction before it
 */
export function requiresJudgeInstruction(phase: TrialPhase): boolean {
  const phaseName = phase.name.toLowerCase();
  
  // Judge instructions are needed before all counsel action phases
  // But NOT before judge/jury actions (deliberation, verdict)
  if (phaseName.includes('deliberation') || phaseName.includes('verdict delivery')) {
    return false;
  }

  // All trial phases except the judge instruction phase itself need instructions
  if (phase.category === 'trial' && !phaseName.includes('judge instruction')) {
    return true;
  }

  return false;
}

/**
 * Extract witness number from phase name
 */
export function extractWitnessNumber(phaseName: string): number | undefined {
  const match = phaseName.match(/witness (\d+)/i);
  return match ? parseInt(match[1], 10) : undefined;
}

