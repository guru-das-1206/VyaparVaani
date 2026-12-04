/**
 * Pure, deterministic DSP and Indic language preprocessing utilities supporting
 * VyaparVaani's 15-capability BHASHINI citizen & merchant pipeline:
 * VAD, Denoiser, GC (pitch baseline), TLD, ITN, Punctuation, PF, NER, and TN.
 */

export interface VadAnalysis {
  totalDurationSec: number;
  speechDurationSec: number;
  speechRatioPct: number;
  frameCount: number;
  activeFrames: number;
  peakRms: number;
  noiseFloorRms: number;
  hasSpeech: boolean;
  trimmedSamples: Float32Array;
}

export interface DenoiserResult {
  denoisedSamples: Float32Array;
  estimatedSnrGainDb: number;
  attenuatedFramePct: number;
}

export interface PitchGenderEstimate {
  fundamentalHz: number | null;
  gender: 'male' | 'female' | 'unknown';
  confidence: number;
}

export interface TldResult {
  langCode: string;
  langName: string;
  scriptName: string;
  confidence: number;
  isRomanizedIndic: boolean;
}

export interface ProfanityFilterResult {
  cleanText: string;
  flaggedCount: number;
  flaggedTerms: string[];
  safeToBroadcast: boolean;
}

export interface ExtractedEntity {
  type: 'PERSON' | 'PRODUCT' | 'QUANTITY' | 'CURRENCY' | 'PAYMENT_MODE' | 'TIME';
  text: string;
  normalizedValue?: string;
}

/**
 * 1. VAD (Voice Activity Detection):
 * Splits 16kHz PCM audio into 20ms frames, computes per-frame RMS energy,
 * estimates adaptive noise floor from lower-quartile frames, and isolates active speech.
 */
export function analyzeVoiceActivity(
  samples: Float32Array,
  sampleRate = 16000
): VadAnalysis {
  if (samples.length === 0 || sampleRate <= 0) {
    return {
      totalDurationSec: 0,
      speechDurationSec: 0,
      speechRatioPct: 0,
      frameCount: 0,
      activeFrames: 0,
      peakRms: 0,
      noiseFloorRms: 0,
      hasSpeech: false,
      trimmedSamples: new Float32Array(0),
    };
  }

  const frameSize = Math.max(160, Math.round(sampleRate * 0.02)); // 20ms frames
  const frameCount = Math.max(1, Math.ceil(samples.length / frameSize));
  const frameRms: number[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    frameRms.push(Math.sqrt(sumSq / Math.max(1, end - start)));
  }

  const sorted = [...frameRms].sort((a, b) => a - b);
  const noiseFloorRms = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const peakRms = sorted[sorted.length - 1] ?? 0;
  const threshold = Math.max(0.015, noiseFloorRms * 2.4);

  let activeFrames = 0;
  let firstActive = -1;
  let lastActive = -1;
  for (let f = 0; f < frameCount; f++) {
    if (frameRms[f] >= threshold) {
      activeFrames += 1;
      if (firstActive === -1) firstActive = f;
      lastActive = f;
    }
  }

  const totalDurationSec = Number((samples.length / sampleRate).toFixed(2));
  const speechDurationSec = Number(((activeFrames * frameSize) / sampleRate).toFixed(2));
  const speechRatioPct = Math.round((activeFrames / frameCount) * 100);

  let trimmedSamples = samples;
  if (firstActive !== -1 && lastActive >= firstActive) {
    const padFrames = 3; // 60ms margin around speech
    const startSample = Math.max(0, (firstActive - padFrames) * frameSize);
    const endSample = Math.min(samples.length, (lastActive + padFrames + 1) * frameSize);
    trimmedSamples = samples.slice(startSample, endSample);
  }

  return {
    totalDurationSec,
    speechDurationSec,
    speechRatioPct,
    frameCount,
    activeFrames,
    peakRms: Number(peakRms.toFixed(4)),
    noiseFloorRms: Number(noiseFloorRms.toFixed(4)),
    hasSpeech: activeFrames >= 3 && peakRms >= 0.018,
    trimmedSamples,
  };
}

/**
 * 2. Denoiser:
 * Applies first-order DC/rumble high-pass filter (~85Hz cutoff at 16kHz) plus
 * frame-adaptive soft-knee noise gating to suppress steady kirana fan & street hum.
 */
export function applySpectralNoiseGate(
  samples: Float32Array,
  noiseFloorRms: number,
  sampleRate = 16000
): DenoiserResult {
  if (samples.length === 0) {
    return { denoisedSamples: new Float32Array(0), estimatedSnrGainDb: 0, attenuatedFramePct: 0 };
  }

  const out = new Float32Array(samples.length);
  // First-order high-pass filter to strip low-frequency DC & ceiling fan rumble
  const alpha = 0.965;
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < samples.length; i++) {
    const y = alpha * (prevOut + samples[i] - prevIn);
    prevIn = samples[i];
    prevOut = y;
    out[i] = y;
  }

  const frameSize = Math.max(160, Math.round(sampleRate * 0.02));
  const gateThreshold = Math.max(0.012, noiseFloorRms * 1.9);
  const frameCount = Math.max(1, Math.ceil(out.length / frameSize));
  let attenuatedFrames = 0;
  let noisePowerBefore = 0;
  let noisePowerAfter = 0;

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(out.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += out[i] * out[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));

    if (rms < gateThreshold) {
      attenuatedFrames += 1;
      // Soft-knee attenuation (12% floor preserves natural room tone without harsh clipping)
      const gain = Math.max(0.12, Math.pow(rms / gateThreshold, 1.5));
      noisePowerBefore += sumSq;
      for (let i = start; i < end; i++) {
        out[i] *= gain;
        noisePowerAfter += out[i] * out[i];
      }
    }
  }

  const estimatedSnrGainDb =
    noisePowerBefore > 1e-9 && noisePowerAfter > 1e-12
      ? Number(Math.min(18, Math.max(0, 10 * Math.log10(noisePowerBefore / noisePowerAfter))).toFixed(1))
      : 0;

  return {
    denoisedSamples: out,
    estimatedSnrGainDb,
    attenuatedFramePct: Math.round((attenuatedFrames / frameCount) * 100),
  };
}

/**
 * 3. GC (Gender Classification — Acoustic Fundamental Frequency F0 Estimator):
 * Uses normalized autocorrelation across voiced frames to estimate vocal pitch (Hz).
 * Typical adult voice ranges: Male ~85–165 Hz, Female ~165–275 Hz.
 */
export function estimatePitchAndGender(
  samples: Float32Array,
  sampleRate = 16000
): PitchGenderEstimate {
  if (samples.length < 512 || sampleRate <= 0) {
    return { fundamentalHz: null, gender: 'unknown', confidence: 0 };
  }

  const frameSize = Math.min(1024, samples.length);
  const hop = Math.max(256, Math.floor(frameSize / 2));
  const minLag = Math.floor(sampleRate / 300); // 300 Hz upper bound
  const maxLag = Math.min(Math.floor(sampleRate / 75), frameSize - 2); // 75 Hz lower bound

  const pitchCandidates: number[] = [];

  for (let offset = 0; offset + frameSize <= samples.length; offset += hop) {
    let energy = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[offset + i];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.02) continue; // skip silence frames

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      let normA = 0;
      let normB = 0;
      const limit = frameSize - lag;
      for (let i = 0; i < limit; i++) {
        const a = samples[offset + i];
        const b = samples[offset + i + lag];
        sum += a * b;
        normA += a * a;
        normB += b * b;
      }
      const denom = Math.sqrt(normA * normB);
      const corr = denom > 1e-8 ? sum / denom : 0;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    if (bestLag > 0 && bestCorr >= 0.45) {
      pitchCandidates.push(sampleRate / bestLag);
    }
  }

  if (pitchCandidates.length === 0) {
    return { fundamentalHz: null, gender: 'unknown', confidence: 0 };
  }

  pitchCandidates.sort((a, b) => a - b);
  const medianHz = Math.round(pitchCandidates[Math.floor(pitchCandidates.length / 2)]);
  const gender: 'male' | 'female' = medianHz >= 165 ? 'female' : 'male';
  const distanceFromBoundary = Math.abs(medianHz - 165);
  const confidence = Number(Math.min(0.95, 0.58 + distanceFromBoundary / 120).toFixed(2));

  return { fundamentalHz: medianHz, gender, confidence };
}

/**
 * 4. TLD (Text Language Detection):
 * Identifies Unicode script ranges across India's scheduled languages plus Romanized Hinglish/Tanglish.
 */
export function detectIndicScriptLanguage(text: string): TldResult {
  const clean = text.trim();
  if (!clean) {
    return {
      langCode: 'en',
      langName: 'English',
      scriptName: 'Latin',
      confidence: 0.5,
      isRomanizedIndic: false,
    };
  }

  const scriptMatchers: {
    regex: RegExp;
    langCode: string;
    langName: string;
    scriptName: string;
  }[] = [
    { regex: /[\u0900-\u097F]/g, langCode: 'hi', langName: 'Hindi / Marathi (Devanagari)', scriptName: 'Devanagari' },
    { regex: /[\u0B80-\u0BFF]/g, langCode: 'ta', langName: 'Tamil', scriptName: 'Tamil' },
    { regex: /[\u0980-\u09FF]/g, langCode: 'bn', langName: 'Bengali / Assamese', scriptName: 'Bengali-Assamese' },
    { regex: /[\u0C00-\u0C7F]/g, langCode: 'te', langName: 'Telugu', scriptName: 'Telugu' },
    { regex: /[\u0C80-\u0CFF]/g, langCode: 'kn', langName: 'Kannada', scriptName: 'Kannada' },
    { regex: /[\u0D00-\u0D7F]/g, langCode: 'ml', langName: 'Malayalam', scriptName: 'Malayalam' },
    { regex: /[\u0A80-\u0AFF]/g, langCode: 'gu', langName: 'Gujarati', scriptName: 'Gujarati' },
    { regex: /[\u0A00-\u0A7F]/g, langCode: 'pa', langName: 'Punjabi', scriptName: 'Gurmukhi' },
    { regex: /[\u0B00-\u0B7F]/g, langCode: 'or', langName: 'Odia', scriptName: 'Odia' },
    { regex: /[\u0600-\u06FF]/g, langCode: 'ur', langName: 'Urdu / Kashmiri', scriptName: 'Perso-Arabic' },
    { regex: /[\uABC0-\uABFF]/g, langCode: 'mni', langName: 'Manipuri', scriptName: 'Meitei Mayek' },
    { regex: /[\u1C50-\u1C7F]/g, langCode: 'sat', langName: 'Santali', scriptName: 'Ol Chiki' },
  ];

  let best: { langCode: string; langName: string; scriptName: string; count: number } | null = null;
  for (const matcher of scriptMatchers) {
    const matches = clean.match(matcher.regex);
    const count = matches ? matches.length : 0;
    if (count > 0 && (!best || count > best.count)) {
      best = { ...matcher, count };
    }
  }

  if (best && best.count >= 2) {
    // Distinguish Marathi vs Hindi slightly using Marathi-common characters (ळ, च्या, आहे)
    if (best.langCode === 'hi' && /[ळ]|आहे|च्या|नाही/.test(clean)) {
      return {
        langCode: 'mr',
        langName: 'Marathi',
        scriptName: 'Devanagari',
        confidence: 0.92,
        isRomanizedIndic: false,
      };
    }
    return {
      langCode: best.langCode,
      langName: best.langName,
      scriptName: best.scriptName,
      confidence: 0.96,
      isRomanizedIndic: false,
    };
  }

  // Detect Romanized Hinglish / Tanglish / Benglish / Marathi-English keywords
  const lower = clean.toLowerCase();
  const hinglishCues = /\b(bhai|khata|udhaar|udhar|aata|rupaye|kilo|karo|daal|chawal|baje|shaam|aaj|jama|baki|kitna|banao|hai|mein|aur)\b/g;
  const tanglishCues = /\b(amma|anna|irukku|panna|podu|innaiku|kudunga|evlo|sarakku|kanakku|mela)\b/g;
  const benglishCues = /\b(dada|didi|taka|koto|baki|hishab|chilo|ache|dao)\b/g;

  const hiScore = (lower.match(hinglishCues) || []).length;
  const taScore = (lower.match(tanglishCues) || []).length;
  const bnScore = (lower.match(benglishCues) || []).length;

  if (taScore >= 2 && taScore >= hiScore) {
    return {
      langCode: 'ta',
      langName: 'Tamil (Romanized Tanglish)',
      scriptName: 'Latin (Tanglish)',
      confidence: 0.85,
      isRomanizedIndic: true,
    };
  }
  if (bnScore >= 2 && bnScore >= hiScore) {
    return {
      langCode: 'bn',
      langName: 'Bengali (Romanized Benglish)',
      scriptName: 'Latin (Benglish)',
      confidence: 0.84,
      isRomanizedIndic: true,
    };
  }
  if (hiScore >= 2) {
    return {
      langCode: 'hi',
      langName: 'Hindi (Romanized Hinglish)',
      scriptName: 'Latin (Hinglish)',
      confidence: 0.88,
      isRomanizedIndic: true,
    };
  }

  return {
    langCode: 'en',
    langName: 'English',
    scriptName: 'Latin',
    confidence: 0.9,
    isRomanizedIndic: false,
  };
}

/**
 * 5. PF (Profanity Filter):
 * Screens retail WhatsApp receipts, customer messages, and daily broadcasts for
 * abusive English and Romanized/Devanagari Hinglish words before dispatch.
 */
const PROFANITY_LIST = [
  'idiot',
  'stupid',
  'bastard',
  'damn',
  'crap',
  'hell',
  'shit',
  'fuck',
  'bitch',
  'asshole',
  'bewakoof',
  'ullu',
  'kamina',
  'kamine',
  'bakwas',
  'harami',
  'ghatiya',
  'nalayak',
  'saala',
  'pagal',
  'बकवास',
  'बेवकूफ',
  'कमीना',
  'घटिया',
];

export function runProfanityFilter(text: string): ProfanityFilterResult {
  let cleanText = text;
  const flaggedTerms: string[] = [];

  for (const term of PROFANITY_LIST) {
    const isAscii = /^[a-z]+$/i.test(term);
    const regex = isAscii
      ? new RegExp(`\\b${term}\\b`, 'gi')
      : new RegExp(term, 'g');
    const matches = cleanText.match(regex);
    if (matches && matches.length > 0) {
      flaggedTerms.push(...matches.map((m) => m.toLowerCase()));
      cleanText = cleanText.replace(regex, (m) =>
        m.length <= 2 ? '**' : `${m[0]}${'*'.repeat(Math.max(2, m.length - 1))}`
      );
    }
  }

  return {
    cleanText,
    flaggedCount: flaggedTerms.length,
    flaggedTerms: Array.from(new Set(flaggedTerms)),
    safeToBroadcast: flaggedTerms.length === 0,
  };
}

/**
 * 6. ITN (Inverse / Interactive Text Normalization):
 * Converts spoken vernacular & English quantity/currency phrases into clean
 * canonical digits, units, and INR symbols suitable for POS billing & ledgers.
 */
const SPOKEN_NUMBERS: Record<string, number> = {
  ek: 1,
  one: 1,
  do: 2,
  two: 2,
  teen: 3,
  three: 3,
  char: 4,
  chaar: 4,
  four: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  chhe: 6,
  cheh: 6,
  six: 6,
  saat: 7,
  seven: 7,
  aath: 8,
  eight: 8,
  nau: 9,
  nine: 9,
  das: 10,
  ten: 10,
  bara: 12,
  barah: 12,
  twelve: 12,
  pandrah: 15,
  bees: 20,
  pachas: 50,
  pachaas: 50,
};

export function applyInverseTextNormalization(rawText: string): string {
  let out = rawText.trim();

  // Compound spoken currency: e.g., "paanch sau rupaye" -> "₹500", "ek hazaar rupaye" -> "₹1000"
  out = out.replace(
    /\b(ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine)\s+(sau|hundred)\s*(rupaye|rupees|rs\.?)?\b/gi,
    (_m, numWord: string, _mult: string, curr?: string) => {
      const n = SPOKEN_NUMBERS[numWord.toLowerCase()] ?? 1;
      return curr ? `₹${n * 100}` : `${n * 100}`;
    }
  );

  out = out.replace(
    /\b(ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|das|ten)\s+(hazaar|hazar|thousand)\s*(rupaye|rupees|rs\.?)?\b/gi,
    (_m, numWord: string, _mult: string, curr?: string) => {
      const n = SPOKEN_NUMBERS[numWord.toLowerCase()] ?? 1;
      return curr ? `₹${n * 1000}` : `${n * 1000}`;
    }
  );

  // Spoken quantity + retail unit: e.g., "do kilo" -> "2 kg", "ek liter" -> "1 L"
  out = out.replace(
    /\b(ek|one|do|two|teen|three|char|chaar|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten|bara|barah|twelve|bees|pachas)\s+(kilo|kilogram|kg|liter|litre|ltr|bag|bags|packet|packets|pack|packs|dozen|bottle|bottles)\b/gi,
    (_m, numWord: string, unitRaw: string) => {
      const n = SPOKEN_NUMBERS[numWord.toLowerCase()];
      if (!n) return _m;
      const u = unitRaw.toLowerCase();
      if (u === 'kilo' || u === 'kilogram' || u === 'kg') return `${n} kg`;
      if (u === 'liter' || u === 'litre' || u === 'ltr') return `${n} L`;
      return `${n} ${unitRaw.toLowerCase()}`;
    }
  );

  // Numeric amount followed by "rupaye" / "rupees" / "rs" -> "₹N"
  out = out.replace(/\b(\d+(?:,\d{2,3})*)\s*(?:rupaye|rupees|rs\.?)\b/gi, '₹$1');

  // Spoken percentage: "das percent" -> "10%"
  out = out.replace(
    /\b(paanch|panch|five|das|ten|pandrah|bees|pachas)\s*percent\b/gi,
    (_m, numWord: string) => `${SPOKEN_NUMBERS[numWord.toLowerCase()] ?? numWord}%`
  );

  // Normalize extra whitespace
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * 7. TN (Text Normalization for TTS):
 * Expands symbols, currency formats, abbreviations, and UPI URIs into natural
 * spoken phrasing so BHASHINI TTS & browser voice playback read bills clearly.
 */
export function normalizeTextForTts(text: string): string {
  let out = text.trim();

  // Replace raw upi://pay?... links with spoken-friendly notice
  out = out.replace(/upi:\/\/pay\?[^\s]+/gi, 'UPI payment link attached on WhatsApp.');

  // Currency symbols: ₹4,450 -> 4450 rupees
  out = out.replace(/₹\s*(\d[\d,]*)/g, (_m, amt: string) => `${amt.replace(/,/g, '')} rupees`);

  // Retail units & abbreviations
  out = out.replace(/\b(\d+)\s*kg\b/gi, '$1 kilogram');
  out = out.replace(/\b(\d+)\s*g\b/gi, '$1 grams');
  out = out.replace(/\b(\d+)\s*L\b/g, '$1 liter');
  out = out.replace(/\b(\d+)\s*ml\b/gi, '$1 milliliters');
  out = out.replace(/\b(\d+)×/g, '$1 times ');
  out = out.replace(/\b(\d+)%/g, '$1 percent');
  out = out.replace(/\bUPI\b/g, 'U P I');
  out = out.replace(/\bPO\b/g, 'purchase order');
  out = out.replace(/\bSKU\b/g, 'item');

  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * 8. Deterministic Punctuation restoration fallback for raw ASR text.
 */
export function restoreBasicPunctuation(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  if (/[.!?।]$/.test(capitalized)) return capitalized;
  const isQuestion = /\b(kitna|kya|kab|kaun|evlo|koto|how much|what|when)\b/i.test(capitalized);
  return `${capitalized}${isQuestion ? '?' : '.'}`;
}

/**
 * 9. Fast deterministic retail NER fallback (augments server-side BHASHINI/Gemini NER).
 */
export function extractRetailEntitiesDeterministic(
  text: string,
  knownCustomers: string[],
  knownProducts: string[]
): ExtractedEntity[] {
  const entities: ExtractedEntity[] = [];
  const lower = text.toLowerCase();

  for (const name of knownCustomers) {
    const first = name.split(' ')[0].toLowerCase();
    if (lower.includes(name.toLowerCase()) || (first.length >= 4 && lower.includes(first))) {
      entities.push({ type: 'PERSON', text: name });
    }
  }

  for (const product of knownProducts) {
    const tokens = product.toLowerCase().split(/\s+/).filter((t) => t.length >= 4);
    if (lower.includes(product.toLowerCase()) || tokens.some((t) => lower.includes(t))) {
      entities.push({ type: 'PRODUCT', text: product });
    }
  }

  const currencyMatches = text.match(/₹\s?\d[\d,]*/g) || [];
  for (const c of currencyMatches) {
    entities.push({ type: 'CURRENCY', text: c.replace(/\s+/g, '') });
  }

  const qtyMatches = text.match(/\b\d+\s?(?:kg|L|bag|bags|pack|packs|packet|packets|dozen|bottle|bottles)\b/gi) || [];
  for (const q of qtyMatches) {
    entities.push({ type: 'QUANTITY', text: q });
  }

  if (/\b(udhaar|udhar|khata|credit)\b/i.test(text)) {
    entities.push({ type: 'PAYMENT_MODE', text: 'UDHAAR (Khata Credit)' });
  } else if (/\b(upi|gpay|phonepe|paytm)\b/i.test(text)) {
    entities.push({ type: 'PAYMENT_MODE', text: 'UPI' });
  } else if (/\b(cash|nagad)\b/i.test(text)) {
    entities.push({ type: 'PAYMENT_MODE', text: 'CASH' });
  }

  return entities;
}
