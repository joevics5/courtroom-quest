/**
 * Witnesses answer with the words they say, nothing else. Models like to add stage directions such as
 * *fidgets with his tie* or (looks away) or [pauses]; this removes them so only the spoken answer is left.
 */
const ACTION_START = new RegExp(
  '^(?:looks?|looking|glances?|glancing|shifts?|shifting|fidget\\w*|pauses?|pausing|sighs?|sighing|shrugs?|shrugging|nods?|nodding|' +
  'smiles?|smiling|frowns?|frowning|laughs?|laughing|coughs?|coughing|hesitat\\w*|swallows?|swallowing|clears?|crosses|crossing|' +
  'wipes?|wiping|stares?|staring|squirms?|trembl\\w*|nervous\\w*|angr\\w*|quietly|softly|slowly|loudly|visibly|awkwardly|' +
  'uncomfortabl\\w*|defensive\\w*|tense\\w*|tears?|crying|whispers?|whispering|mutters?|muttering|leans?|leaning|folds?|folding|' +
  'taps?|tapping|rubs?|rubbing|avoids?|avoiding|averts?|averting|eyes?|voice|beat|' +
  // Spanish gestures: (mira hacia otro lado), (suspira), (se encoge de hombros)...
  // French gestures: (détourne le regard), (soupire), (hausse les épaules)...
  'd[ée]tourn\\w*|soupir\\w*|hausse\\w*|h[ée]site\\w*|h[ée]sitant|avale\\w*|regard\\w*|hoche\\w*|sourit|souriant|fronce\\w*|rit|riant|tousse\\w*|se racle|chuchot\\w*|' +
  'murmur\\w*|se (?:penche|tortille|tourne|redresse)|crois\\w*|[ée]vite\\w*|pleur\\w*|nerveu\\w*|d.une voix|[àa] voix|lentement|doucement|silence|' +
  // Portuguese gestures: (olha para o lado), (suspira), (dá de ombros)...
  'olha\\w*|olhando|hesita\\w*|engole|engolindo|d[aá] de ombros|balan[cç]a\\w*|acena\\w*|sorri\\w*|franz\\w*|ri|rindo|pigarre\\w*|sussurr\\w*|' +
  'murmur\\w*|se (?:inclina|mexe|ajeita)|cruza\\w*|desvia\\w*|chora\\w*|nervos\\w*|em voz|com voz|lentamente|baixinho|' +
  'mira\\w*|suspira\\w*|duda\\w*|titubea\\w*|traga\\w*|pausa\\w*|silencio|baja\\w*|aparta\\w*|niega\\w*|asiente|asintiendo|sonr[ií]e\\w*|' +
  'frunce|fruncien\\w*|r[ií]e|riendo|tose|tosiendo|carraspea\\w*|susurra\\w*|murmura\\w*|se (?:inclina|encoge|remueve|mueve|toca|frota|queda|cruza|aclara)|' +
  'cruza\\w*|evita\\w*|llora\\w*|nervios\\w*|tenso|tensa|en voz|con voz|lentamente|suavemente)\\b', 'i'
);

// Arabic gestures: (ينظر بعيداً)، (تتنهد)، (بتوتر)... A separate pattern because \b does not work on Arabic letters.
const ARABIC_ACTION = /^(?:[يت](?:نظر|تنهد|هز|تردد|بتسم|ضحك|سعل|بلع|تململ|شيح|قطب|همس|تمتم|بكي|فرك|عقد|ميل|تجنب|توقف|صمت)|بتوتر|بعصبية|بهدوء|بصوت|بتردد|في صمت|صمت)/;

export function stripStageDirections(text: string): string {
  let out = text
    // *fidgets nervously*  and  **pauses**
    .replace(/\*{1,3}[^*\n]{1,200}?\*{1,3}/g, ' ')
    // [pauses]  [looks away]
    .replace(/\[[^\]\n]{1,200}\]/g, ' ')
    // (looks away)  -- only short asides that read like an action; spoken parentheses stay
    .replace(/\(([^()\n]{1,80})\)/g, (whole, inner: string) =>
      inner.trim().split(/\s+/).length <= 8 && (ACTION_START.test(inner.trim()) || ARABIC_ACTION.test(inner.trim())) ? ' ' : whole
    );
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?،؛؟])/g, '$1').replace(/^[ \t]+|[ \t]+$/gm, '').trim();
  // never hand back an empty answer because the whole reply was a gesture
  return out || text.trim();
}
