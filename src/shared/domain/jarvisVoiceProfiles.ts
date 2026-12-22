/**
 * VIDYA AI Smart Voice Profiles & Hinglish-to-Hindi Pronunciation Engine
 *
 * Defines high-quality Male (JARVIS style) and Female (smart assistant / FRIDAY style)
 * voice personas that work seamlessly across:
 *   - Gemini 3.8 Flash Lite TTS (native hi-IN & en-IN studio human voices)
 *   - Device Neural / Google / Microsoft Edge Online SpeechSynthesis (zero-key instant fallback)
 *   - Groq Orpheus English TTS (when configured)
 *
 * Also converts common Romanized Hinglish phrases/words into crisp Devanagari script
 * strictly for Hindi TTS voices so Hindi actually sounds natural and human rather than
 * English-accented phonetic gibberish.
 */

export type JarvisGeminiVoiceName =
  | 'Orus'
  | 'Charon'
  | 'Puck'
  | 'Aoede'
  | 'Kore'
  | 'Leda'
  | 'Zephyr';

export type JarvisGroqVoiceName =
  | 'troy'
  | 'daniel'
  | 'austin'
  | 'diana'
  | 'autumn'
  | 'hannah';

export interface JarvisVoiceProfile {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  gender: 'male' | 'female';
  preferredLang: 'hi-IN' | 'en-IN';
  geminiVoice: JarvisGeminiVoiceName;
  groqVoice: JarvisGroqVoiceName;
  browserPitch: number;
  browserRateMultiplier: number;
  sampleHindi: string;
  sampleEnglish: string;
}

export const DEFAULT_JARVIS_VOICE_PROFILE_ID = 'hindi_female_swara';

export const JARVIS_VOICE_PROFILES: readonly JarvisVoiceProfile[] = [
  {
    id: 'hindi_female_swara',
    label: 'Swara / Kore · Smart Hindi Female (Best Hindi)',
    shortLabel: 'Swara · Female (HI)',
    description: 'Clear, natural female voice tuned for fluent Hindi & Hinglish.',
    gender: 'female',
    preferredLang: 'hi-IN',
    geminiVoice: 'Kore',
    groqVoice: 'diana',
    browserPitch: 1.04,
    browserRateMultiplier: 0.98,
    sampleHindi: 'नमस्ते सर, मैं विद्या एआई हूँ। आपकी नई स्मार्ट हिंदी आवाज़ बिल्कुल तैयार है।',
    sampleEnglish: 'Hello Sir, I am Vidya AI. Your smart female assistant voice is active and ready.',
  },
  {
    id: 'smart_female_aoede',
    label: 'Ananya / Aoede · Warm Hinglish Female (FRIDAY)',
    shortLabel: 'Aoede · Female (Warm)',
    description: 'Expressive, smooth female assistant inspired by Iron Man’s FRIDAY.',
    gender: 'female',
    preferredLang: 'hi-IN',
    geminiVoice: 'Aoede',
    groqVoice: 'autumn',
    browserPitch: 1.06,
    browserRateMultiplier: 1.0,
    sampleHindi: 'जी सर, बताइए क्या काम करना है? मैं पूरे ऐप को संभालने के लिए तैयार हूँ।',
    sampleEnglish: 'At your service, Sir. Tell me what you need and I will handle it right away.',
  },
  {
    id: 'hindi_male_charon',
    label: 'Madhur / Charon · Deep Hindi Male',
    shortLabel: 'Madhur · Male (HI)',
    description: 'Calm, confident deep male voice with crisp Devanagari Hindi clarity.',
    gender: 'male',
    preferredLang: 'hi-IN',
    geminiVoice: 'Charon',
    groqVoice: 'daniel',
    browserPitch: 0.92,
    browserRateMultiplier: 0.97,
    sampleHindi: 'नमस्ते सर, मैं विद्या एआई हूँ। सभी एडमिन कंट्रोल और वीडियो सेंटर तैयार हैं।',
    sampleEnglish: 'Good to see you, Sir. All VidyaSetu modules are standing by.',
  },
  {
    id: 'jarvis_male_orus',
    label: 'JARVIS / Orus · Calm Executive Male',
    shortLabel: 'JARVIS · Male (EN)',
    description: 'Composed, refined British/Indian executive assistant tone.',
    gender: 'male',
    preferredLang: 'en-IN',
    geminiVoice: 'Orus',
    groqVoice: 'troy',
    browserPitch: 0.9,
    browserRateMultiplier: 0.96,
    sampleHindi: 'जी सर, सिस्टम्स ऑनलाइन हैं। बोलिए, कौन-सा मॉड्यूल खोलूँ?',
    sampleEnglish: 'All systems online, Sir. Which module shall I open for you?',
  },
  {
    id: 'smart_female_leda',
    label: 'Leda · Friendly Young Female',
    shortLabel: 'Leda · Female (Bright)',
    description: 'Bright, energetic young female voice for fast interactive commands.',
    gender: 'female',
    preferredLang: 'hi-IN',
    geminiVoice: 'Leda',
    groqVoice: 'hannah',
    browserPitch: 1.08,
    browserRateMultiplier: 1.02,
    sampleHindi: 'हाय सर! मैं रेडी हूँ। कोई भी नोट्स या वीडियो तुरंत खोलने के लिए बोलिए।',
    sampleEnglish: 'Hi Sir! Ready whenever you are. Just ask and I will jump straight there.',
  },
  {
    id: 'jarvis_male_puck',
    label: 'Puck · Smart Energetic Male',
    shortLabel: 'Puck · Male (Fast)',
    description: 'Lively, sharp male voice for quick operational updates.',
    gender: 'male',
    preferredLang: 'en-IN',
    geminiVoice: 'Puck',
    groqVoice: 'austin',
    browserPitch: 0.97,
    browserRateMultiplier: 1.02,
    sampleHindi: 'रेडी सर! आदेश दीजिए, मैं तुरंत स्क्रीन पर काम शुरू करता हूँ।',
    sampleEnglish: 'Online and fast, Sir. Give me the command and I will execute it right now.',
  },
] as const;

const LEGACY_VOICE_MAP: Record<string, string> = {
  troy: 'jarvis_male_orus',
  orus: 'jarvis_male_orus',
  daniel: 'hindi_male_charon',
  charon: 'hindi_male_charon',
  madhur: 'hindi_male_charon',
  austin: 'jarvis_male_puck',
  puck: 'jarvis_male_puck',
  diana: 'hindi_female_swara',
  kore: 'hindi_female_swara',
  swara: 'hindi_female_swara',
  autumn: 'smart_female_aoede',
  aoede: 'smart_female_aoede',
  hannah: 'smart_female_leda',
  leda: 'smart_female_leda',
  zephyr: 'smart_female_aoede',
};

export function resolveJarvisVoiceProfile(voiceId?: string | null): JarvisVoiceProfile {
  const key = (voiceId || DEFAULT_JARVIS_VOICE_PROFILE_ID).trim().toLowerCase();
  const direct = JARVIS_VOICE_PROFILES.find((p) => p.id === key);
  if (direct) return direct;
  const mappedId = LEGACY_VOICE_MAP[key];
  if (mappedId) {
    const mapped = JARVIS_VOICE_PROFILES.find((p) => p.id === mappedId);
    if (mapped) return mapped;
  }
  return JARVIS_VOICE_PROFILES[0];
}

export function getVoiceProfileSelectOptions(): Array<{ id: string; label: string }> {
  return JARVIS_VOICE_PROFILES.map((p) => ({ id: p.id, label: p.label }));
}

const VOICE_PROFILE_STORAGE_KEY = 'vidya_jarvis_voice_profile_v1';
const VOICE_PROFILE_CHANGE_EVENT = 'vidya-voice-profile-changed';

export function getSavedVoiceProfileId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VOICE_PROFILE_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export function saveVoiceProfileId(profileId: string): void {
  if (typeof window === 'undefined') return;
  const resolved = resolveJarvisVoiceProfile(profileId).id;
  try {
    window.localStorage.setItem(VOICE_PROFILE_STORAGE_KEY, resolved);
  } catch {
    // Ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(VOICE_PROFILE_CHANGE_EVENT, { detail: resolved }));
  } catch {
    // Ignore event dispatch errors
  }
}

export function subscribeVoiceProfileChanges(cb: (profileId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<string>).detail;
    if (typeof detail === 'string' && detail.trim()) {
      cb(resolveJarvisVoiceProfile(detail).id);
    }
  };
  window.addEventListener(VOICE_PROFILE_CHANGE_EVENT, handler);
  return () => window.removeEventListener(VOICE_PROFILE_CHANGE_EVENT, handler);
}

// ---------------------------------------------------------------------------
// Hinglish -> Spoken Devanagari Hindi Converter
// ---------------------------------------------------------------------------

const HINGLISH_PHRASES: Array<[RegExp, string]> = [
  [/\bji sir\b/gi, 'जी सर'],
  [/\bnamaste sir\b/gi, 'नमस्ते सर'],
  [/\bmain ready hoon\b/gi, 'मैं रेडी हूँ'],
  [/\bbilkul ready hain?\b/gi, 'बिल्कुल रेडी हैं'],
  [/\bkya kaam karna hai\b/gi, 'क्या काम करना है'],
  [/\bboliye kya\b/gi, 'बोलिए क्या'],
  [/\bkhol diya hai\b/gi, 'खोल दिया है'],
  [/\bkhol raha hoon\b/gi, 'खोल रहा हूँ'],
  [/\bho gaya hai\b/gi, 'हो गया है'],
  [/\bho gayi hai\b/gi, 'हो गई है'],
  [/\bho gaye hain\b/gi, 'हो गए हैं'],
  [/\bkar diya hai\b/gi, 'कर दिया है'],
  [/\bkar raha hoon\b/gi, 'कर रहा हूँ'],
  [/\bkar rahi hoon\b/gi, 'कर रही हूँ'],
  [/\bdikha raha hoon\b/gi, 'दिखा रहा हूँ'],
  [/\bdikha rahi hoon\b/gi, 'दिखा रही हूँ'],
  [/\bcheck kar liya hai\b/gi, 'चेक कर लिया है'],
  [/\bcheck kar raha hoon\b/gi, 'चेक कर रहा हूँ'],
  [/\bsamajh raha hoon\b/gi, 'समझ रहा हूँ'],
  [/\bbana raha hai\b/gi, 'बना रहा है'],
  [/\bmaaf kijiye\b/gi, 'माफ़ कीजिए'],
  [/\bdhanyawad\b/gi, 'धन्यवाद'],
  [/\bshukriya\b/gi, 'शुक्रिया'],
  [/\bsab theek hai\b/gi, 'सब ठीक है'],
  [/\bkuch nahi\b/gi, 'कुछ नहीं'],
  [/\bkoi problem nahi\b/gi, 'कोई प्रॉब्लम नहीं'],
  [/\bsabse pehle\b/gi, 'सबसे पहले'],
  [/\bvidya ai\b/gi, 'विद्या एआई'],
  [/\bvidyasetu\b/gi, 'विद्यासेतु'],
  [/\bjarvis\b/gi, 'जार्विस'],
  [/\bclass 10\b/gi, 'क्लास दस'],
  [/\bclass 12\b/gi, 'क्लास बारह'],
  [/\bpdf\b/gi, 'पीडीएफ'],
  [/\bpyqs?\b/gi, 'पीवाईक्यू'],
  [/\bmcqs?\b/gi, 'एमसीक्यू'],
  [/\btts\b/gi, 'टीटीएस'],
  [/\bai\b/gi, 'एआई'],
  [/\bapi\b/gi, 'एपीआई'],
  [/\bist\b/gi, 'आईएसटी'],
];

const HINGLISH_WORDS: Record<string, string> = {
  namaste: 'नमस्ते',
  ji: 'जी',
  sir: 'सर',
  main: 'मैं',
  mein: 'में',
  mera: 'मेरा',
  meri: 'मेरी',
  mere: 'मेरे',
  aap: 'आप',
  aapka: 'आपका',
  aapki: 'आपकी',
  aapke: 'आपके',
  apna: 'अपना',
  apni: 'अपनी',
  apne: 'अपने',
  tum: 'तुम',
  hum: 'हम',
  hamara: 'हमारा',
  hoon: 'हूँ',
  hu: 'हूँ',
  hai: 'है',
  hain: 'हैं',
  tha: 'था',
  thi: 'थी',
  the: 'थे',
  hoga: 'होगा',
  hogi: 'होगी',
  honge: 'होंगे',
  kar: 'कर',
  karo: 'करो',
  kijiye: 'कीजिए',
  karna: 'करना',
  karni: 'करनी',
  karne: 'करने',
  karta: 'करता',
  karti: 'करती',
  kiya: 'किया',
  diya: 'दिया',
  diyi: 'दी',
  gaya: 'गया',
  gayi: 'गई',
  gaye: 'गए',
  raha: 'रहा',
  rahi: 'रही',
  rahe: 'रहे',
  sakenge: 'सकेंगे',
  sakta: 'सकता',
  sakti: 'सकती',
  sakte: 'सकते',
  kya: 'क्या',
  kaise: 'कैसे',
  kaisa: 'कैसा',
  kaisi: 'कैसी',
  kahan: 'कहाँ',
  kab: 'कब',
  kaun: 'कौन',
  kaunsa: 'कौनसा',
  kyun: 'क्यों',
  kyunki: 'क्योंकि',
  aur: 'और',
  ya: 'या',
  par: 'पर',
  lekin: 'लेकिन',
  magar: 'मगर',
  bhi: 'भी',
  hi: 'ही',
  toh: 'तो',
  abhi: 'अभी',
  ab: 'अब',
  aaj: 'आज',
  kal: 'कल',
  pehle: 'पहले',
  baad: 'बाद',
  turant: 'तुरंत',
  jaldi: 'जल्दी',
  bilkul: 'बिल्कुल',
  bahut: 'बहुत',
  accha: 'अच्छा',
  achha: 'अच्छा',
  achhi: 'अच्छी',
  badiya: 'बढ़िया',
  badhiya: 'बढ़िया',
  theek: 'ठीक',
  thik: 'ठीक',
  nahin: 'नहीं',
  nahi: 'नहीं',
  na: 'ना',
  haan: 'हाँ',
  ha: 'हाँ',
  sab: 'सब',
  sabhi: 'सभी',
  saare: 'सारे',
  saari: 'सारी',
  poora: 'पूरा',
  pura: 'पूरा',
  poori: 'पूरी',
  kaam: 'काम',
  baat: 'बात',
  awaaz: 'आवाज़',
  aawaz: 'आवाज़',
  boliye: 'बोलिए',
  bolo: 'बोलो',
  batayein: 'बताइए',
  bataiye: 'बताइए',
  batao: 'बताओ',
  bataya: 'बताया',
  dikhao: 'दिखाइए',
  dikhaiye: 'दिखाइए',
  kholo: 'खोलिए',
  kholiye: 'खोलिए',
  khol: 'खोल',
  dekh: 'देख',
  dekho: 'देखिए',
  dekhiye: 'देखिए',
  mila: 'मिला',
  mile: 'मिले',
  mili: 'मिली',
  chahiye: 'चाहिए',
  jaise: 'जैसे',
  liye: 'लिए',
  saath: 'साथ',
  sath: 'साथ',
  se: 'से',
  ko: 'को',
  ka: 'का',
  ki: 'की',
  ke: 'के',
  ne: 'ने',
  pe: 'पे',
  yahan: 'यहाँ',
  wahan: 'वहाँ',
  yah: 'यह',
  yeh: 'यह',
  ye: 'ये',
  woh: 'वह',
  wo: 'वो',
  is: 'इस',
  us: 'उस',
  in: 'इन',
  un: 'उन',
  koi: 'कोई',
  kuch: 'कुछ',
  ek: 'एक',
  do: 'दो',
  teen: 'तीन',
  char: 'चार',
  paanch: 'पाँच',
  dus: 'दस',
  barah: 'बारह',
  taiyar: 'तैयार',
  tayar: 'तैयार',
  shuru: 'शुरू',
  band: 'बंद',
  sambhal: 'सँभाल',
  rakha: 'रखा',
  rakhi: 'रखी',
  bheja: 'भेजा',
  bhej: 'भेज',
  likha: 'लिखा',
  nayi: 'नई',
  naya: 'नया',
  naye: 'नए',
  purana: 'पुराना',
  purane: 'पुराने',
  madad: 'मदद',
  khul: 'खुल',
  chal: 'चल',
  chalu: 'चालू',
  ho: 'हो',
  ja: 'जा',
  de: 'दे',
  le: 'ले',
  aa: 'आ',
  aayi: 'आई',
  aaya: 'आया',
  samajh: 'समझ',
  sun: 'सुन',
  suniye: 'सुनिए',
  padh: 'पढ़',
  jaankari: 'जानकारी',
  jankari: 'जानकारी',
  sawal: 'सवाल',
  jawab: 'जवाब',
  samay: 'समय',
  waqt: 'वक्त',
  cheez: 'चीज़',
  tarah: 'तरह',
  wala: 'वाला',
  wali: 'वाली',
  wale: 'वाले',
  bas: 'बस',
  sirf: 'सिर्फ',
  zyda: 'ज़्यादा',
  zyada: 'ज़्यादा',
  kam: 'कम',
  lagbhag: 'लगभग',
  agar: 'अगर',
  jab: 'जब',
  tab: 'तब',
  phir: 'फिर',
  fir: 'फिर',
  dobara: 'दोबारा',
  milta: 'मिलता',
  milte: 'मिलते',
  rehta: 'रहता',
  rahta: 'रहता',
  di: 'दी',
  li: 'ली',
  yaad: 'याद',
  zaroori: 'ज़रूरी',
  zaroor: 'ज़रूर',
  bina: 'बिना',
  sahi: 'सही',
  galat: 'गलत',
  alag: 'अलग',
  khas: 'खास',
};

/**
 * Checks whether a sentence contains meaningful Romanized Hindi/Hinglish cues.
 */
export function hasRomanizedHinglishCues(text: string): boolean {
  const tokens = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (tokens.length === 0) return false;
  let hits = 0;
  for (const t of tokens) {
    if (
      t === 'hai' ||
      t === 'hain' ||
      t === 'hoon' ||
      t === 'kya' ||
      t === 'aap' ||
      t === 'main' ||
      t === 'mein' ||
      t === 'ji' ||
      t === 'namaste' ||
      t === 'boliye' ||
      t === 'dikhao' ||
      t === 'khol' ||
      t === 'kholo' ||
      t === 'kaam' ||
      t === 'nahin' ||
      t === 'nahi' ||
      t === 'ho' ||
      t === 'gaya' ||
      t === 'gayi' ||
      t === 'raha' ||
      t === 'rahi' ||
      t === 'karo' ||
      t === 'karna' ||
      t === 'aur' ||
      t === 'sab' ||
      t === 'sabhi' ||
      t === 'saare' ||
      t === 'bilkul' ||
      t === 'aaj' ||
      t === 'kal' ||
      t === 'abhi' ||
      t === 'theek' ||
      t === 'badhiya'
    ) {
      hits += 1;
      if (hits >= 1) return true;
    }
  }
  return false;
}

/**
 * Converts Romanized Hinglish text into natural Devanagari Hindi for Hindi TTS voices
 * while leaving English technical words (Video, Notes, Dashboard, Settings, etc.) untouched.
 */
export function convertHinglishToSpokenHindi(rawText: string): string {
  const cleaned = rawText
    .replace(/\[Provider Notice:[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s*&\s*/g, ' और ')
    .replace(/\s*\/\s*/g, ' या ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  // Apply multi-word phrase substitutions first for natural Hindi prosody
  let out = cleaned;
  for (const [pattern, replacement] of HINGLISH_PHRASES) {
    out = out.replace(pattern, replacement);
  }

  // Only perform word-level Hinglish -> Devanagari conversion when text has Hinglish cues
  // or already contains Devanagari (so pure English technical sentences stay pure English).
  const alreadyHasDevanagari = /[\u0900-\u097F]/.test(out);
  if (!alreadyHasDevanagari && !hasRomanizedHinglishCues(out)) {
    return out;
  }

  out = out.replace(/\b([A-Za-z]+)\b/g, (word) => {
    const lower = word.toLowerCase();
    // Avoid converting ambiguous English short words inside pure English phrases
    if (lower === 'in' && /[A-Z][a-z]+ in [A-Z]/.test(cleaned)) return word;
    if (lower === 'to' || lower === 'is' || lower === 'on' || lower === 'at' || lower === 'for' || lower === 'the' || lower === 'and') {
      return word;
    }
    // Note: keep "is" / "in" as English unless clearly surrounded by Hindi context; handled safely below
    const mapped = HINGLISH_WORDS[lower];
    return mapped ?? word;
  });

  // Replace sentence-ending period only when clearly Hindi; clean spacing
  return out
    .replace(/\s+([.,?!।])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
