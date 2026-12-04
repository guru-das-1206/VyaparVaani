import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeVoiceActivity,
  applyInverseTextNormalization,
  applySpectralNoiseGate,
  detectIndicScriptLanguage,
  estimatePitchAndGender,
  extractRetailEntitiesDeterministic,
  normalizeTextForTts,
  restoreBasicPunctuation,
  runProfanityFilter,
} from './bhashiniPipeline';

function generateSyntheticSpeechPcm(freqHz: number, sampleRate = 16000): Float32Array {
  // 0.3s silence/noise + 0.6s voiced sine-harmonic speech + 0.3s silence/noise
  const totalSamples = Math.round(sampleRate * 1.2);
  const pcm = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    // Steady low-level shop noise
    const noise = Math.sin(2 * Math.PI * 55 * t) * 0.008;
    const isSpeech = t >= 0.3 && t <= 0.9;
    const speech = isSpeech
      ? Math.sin(2 * Math.PI * freqHz * t) * 0.25 + Math.sin(2 * Math.PI * freqHz * 2 * t) * 0.08
      : 0;
    pcm[i] = noise + speech;
  }
  return pcm;
}

test('VAD accurately detects speech segments and trims leading/trailing silence', () => {
  const pcm = generateSyntheticSpeechPcm(125);
  const vad = analyzeVoiceActivity(pcm, 16000);
  assert.equal(vad.hasSpeech, true);
  assert.ok(vad.speechRatioPct >= 40 && vad.speechRatioPct <= 65);
  assert.ok(vad.trimmedSamples.length < pcm.length);
});

test('Denoiser attenuates background noise frames and yields positive SNR gain', () => {
  const pcm = generateSyntheticSpeechPcm(130);
  const vad = analyzeVoiceActivity(pcm, 16000);
  const denoised = applySpectralNoiseGate(pcm, vad.noiseFloorRms, 16000);
  assert.equal(denoised.denoisedSamples.length, pcm.length);
  assert.ok(denoised.attenuatedFramePct > 25);
  assert.ok(denoised.estimatedSnrGainDb > 0);
});

test('GC pitch estimator distinguishes male (~120Hz) vs female (~220Hz) fundamental frequency', () => {
  const malePcm = generateSyntheticSpeechPcm(120);
  const femalePcm = generateSyntheticSpeechPcm(220);

  const maleEst = estimatePitchAndGender(malePcm, 16000);
  const femaleEst = estimatePitchAndGender(femalePcm, 16000);

  assert.equal(maleEst.gender, 'male');
  assert.ok(maleEst.fundamentalHz !== null && maleEst.fundamentalHz >= 105 && maleEst.fundamentalHz <= 135);

  assert.equal(femaleEst.gender, 'female');
  assert.ok(femaleEst.fundamentalHz !== null && femaleEst.fundamentalHz >= 200 && femaleEst.fundamentalHz <= 240);
});

test('TLD detects Devanagari, Tamil, Bengali, and Romanized Hinglish accurately', () => {
  assert.equal(detectIndicScriptLanguage('रमेश भाई का खाता बैलेंस ₹4450 है').langCode, 'hi');
  assert.equal(detectIndicScriptLanguage('இன்று ஆஷிர்வாத் ஆட்டா 10% தள்ளுபடி').langCode, 'ta');
  assert.equal(detectIndicScriptLanguage('সুমন দা-র খাতায় ₹৫৮৬ বাকি আছে').langCode, 'bn');

  const hinglish = detectIndicScriptLanguage('Ramesh bhai ke khata mein do kilo aata daal do');
  assert.equal(hinglish.langCode, 'hi');
  assert.equal(hinglish.isRomanizedIndic, true);
});

test('PF profanity filter masks unsafe English and Hinglish terms', () => {
  const safe = runProfanityFilter('Aaj fresh Aashirvaad atta ₹380 mein mil raha hai.');
  assert.equal(safe.safeToBroadcast, true);
  assert.equal(safe.flaggedCount, 0);

  const unsafe = runProfanityFilter('Yeh bakwas quality mat bhejna idiot customer ko');
  assert.equal(unsafe.safeToBroadcast, false);
  assert.equal(unsafe.flaggedCount, 2);
  assert.ok(!unsafe.cleanText.toLowerCase().includes('bakwas'));
  assert.ok(!unsafe.cleanText.toLowerCase().includes('idiot'));
});

test('ITN converts spoken Hinglish numbers, units, and currencies into billing format', () => {
  const raw = 'ramesh bhai ko do kilo aata aur ek liter oil paanch sau rupaye udhaar';
  const normalized = applyInverseTextNormalization(raw);
  assert.ok(normalized.includes('2 kg'));
  assert.ok(normalized.includes('1 L'));
  assert.ok(normalized.includes('₹500'));
});

test('TN expands currency symbols, units, and UPI links for clear TTS narration', () => {
  const receipt =
    'Total ₹4,450 for 5kg Atta & 1L Oil. Pay via UPI: upi://pay?pa=shreeganesh@okaxis&am=4450';
  const spoken = normalizeTextForTts(receipt);
  assert.ok(spoken.includes('4450 rupees'));
  assert.ok(spoken.includes('5 kilogram'));
  assert.ok(spoken.includes('1 liter'));
  assert.ok(spoken.includes('U P I'));
  assert.ok(!spoken.includes('upi://pay'));
});

test('Punctuation and deterministic NER extract structured retail entities', () => {
  const punctuated = restoreBasicPunctuation('ramesh bhai ka khata kitna baki hai');
  assert.equal(punctuated, 'Ramesh bhai ka khata kitna baki hai?');

  const entities = extractRetailEntitiesDeterministic(
    'Ramesh Sharma took 2 kg Aashirvaad Atta for ₹760 udhaar',
    ['Ramesh Sharma', 'Lakshmi Narayanan'],
    ['Aashirvaad Atta (10kg)', 'Amul Butter']
  );
  assert.ok(entities.some((e) => e.type === 'PERSON' && e.text === 'Ramesh Sharma'));
  assert.ok(entities.some((e) => e.type === 'PRODUCT' && e.text === 'Aashirvaad Atta (10kg)'));
  assert.ok(entities.some((e) => e.type === 'CURRENCY' && e.text === '₹760'));
  assert.ok(entities.some((e) => e.type === 'PAYMENT_MODE'));
});
