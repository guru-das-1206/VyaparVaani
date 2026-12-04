import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Check,
  CheckCircle2,
  FileScan,
  Languages,
  Loader2,
  Mic,
  MicOff,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Volume2,
} from 'lucide-react';
import type { StoreState } from '../types';
import { BHASHINI_LANGUAGES } from '../utils/storeDomain';
import {
  analyzeVoiceActivity,
  applySpectralNoiseGate,
  estimatePitchAndGender,
  ExtractedEntity,
} from '../utils/bhashiniPipeline';
import {
  downsampleWaveformBars,
  encodeFloat32ToWavBase64,
  generateDemoVoicePcm,
  renderSampleBillDataUrl,
  SAMPLE_PAPER_BILLS,
} from '../utils/sampleBillsAndWav';

interface BhashiniStatusInfo {
  configured: boolean;
  hasUserId: boolean;
  hasApiKey: boolean;
  inferenceHost: string;
  supportedLanguageCount: number;
}

interface PipelineStageTrace {
  moduleCode: string;
  label: string;
  engine: 'bhashini' | 'gemini_fallback' | 'dsp_local';
  detail: string;
  latencyMs: number;
}

interface SuggestedBillSale {
  customerName: string;
  paymentMode: 'udhaar' | 'cash' | 'upi';
  items: { itemQuery: string; qty: number }[];
  notes: string;
}

interface OcrResult {
  ocrRawText: string;
  tld: { langCode: string; langName: string; scriptName: string; confidence: number };
  transliteratedText: string;
  itnPunctuatedText: string;
  profanityCheck: { safeToBroadcast: boolean; flaggedCount: number; flaggedTerms: string[]; cleanText: string };
  entities: ExtractedEntity[];
  translatedText: string;
  targetLang: string;
  ttsNormalizedText: string;
  ttsAudioBase64?: string;
  ttsAudioMimeType?: string;
  suggestedSale: SuggestedBillSale | null;
  stages: PipelineStageTrace[];
  totalLatencyMs: number;
}

interface VoicePipelineResult {
  vad: { hasSpeech: boolean; speechRatioPct: number; speechDurationSec: number; totalDurationSec: number };
  denoiser: { enabled: boolean; estimatedSnrGainDb: number; attenuatedFramePct: number };
  ald: { langCode: string; langName: string; confidence: number };
  gender: { label: 'male' | 'female' | 'unknown'; fundamentalHz: number | null; confidence: number };
  asrRawText: string;
  itnPunctuatedText: string;
  profanityCheck: { safeToBroadcast: boolean; flaggedCount: number; flaggedTerms: string[]; cleanText: string };
  transliteratedNative: string;
  entities: ExtractedEntity[];
  translatedText: string;
  targetLang: string;
  ttsNormalizedText: string;
  ttsAudioBase64?: string;
  ttsAudioMimeType?: string;
  suggestedSale: SuggestedBillSale | null;
  stages: PipelineStageTrace[];
  totalLatencyMs: number;
}

interface TextSuiteResult {
  tld: { langCode: string; langName: string; scriptName: string; confidence: number; isRomanizedIndic: boolean };
  profanityCheck: { safeToBroadcast: boolean; flaggedCount: number; flaggedTerms: string[]; cleanText: string };
  itnText: string;
  punctuatedText: string;
  transliteratedText: string;
  transliterationDirection: string;
  entities: ExtractedEntity[];
  translatedText: string;
  targetLang: string;
  ttsNormalizedText: string;
  ttsAudioBase64?: string;
  ttsAudioMimeType?: string;
  stages: PipelineStageTrace[];
  totalLatencyMs: number;
}

interface BhashiniSuiteViewProps {
  storeState: StoreState;
  bhashiniStatus: BhashiniStatusInfo;
  onStateUpdated: (state: StoreState) => void;
  onImportSale: (payload: {
    entryType: 'sale';
    customerQuery: string;
    items: { itemQuery: string; qty: number }[];
    paymentMode: 'udhaar' | 'cash' | 'upi';
    notes?: string;
  }) => Promise<void>;
}

type LabMode = 'ocr' | 'voice' | 'text';

const ALL_15_MODULES: { code: string; name: string; role: string }[] = [
  { code: 'VAD', name: 'Voice Activity Detection', role: 'Speech framing' },
  { code: 'Denoiser', name: 'Acoustic Denoiser', role: 'Shop noise gate' },
  { code: 'ALD', name: 'Audio Language Detection', role: 'Spoken lang ID' },
  { code: 'GC', name: 'Gender Classification', role: 'Voice profile' },
  { code: 'ASR', name: 'Speech Recognition', role: 'Audio → Text' },
  { code: 'OCR', name: 'Optical Character Recog.', role: 'Paper bill scan' },
  { code: 'TLD', name: 'Text Language Detection', role: 'Script & lang ID' },
  { code: 'Transliteration', name: 'Transliteration', role: 'Roman ↔ Indic' },
  { code: 'ITN', name: 'Inverse Text Norm.', role: 'Words → ₹/kg' },
  { code: 'Punctuation', name: 'Punctuation', role: 'Sentence cleanup' },
  { code: 'PF', name: 'Profanity Filter', role: 'Safe broadcast' },
  { code: 'NER', name: 'Named Entity Recog.', role: 'SKU & Khata tags' },
  { code: 'NMT', name: 'Machine Translation', role: '22 Indic langs' },
  { code: 'TN', name: 'Text Norm. (TTS)', role: '₹ → spoken words' },
  { code: 'TTS', name: 'Text-to-Speech', role: 'Regional voice' },
];

const VOICE_SAMPLES = [
  {
    id: 'hinglish-male',
    label: 'Hinglish Counter Sale (Male, ~122 Hz)',
    pitchHz: 122,
    text: 'ramesh bhai ke khate mein do bag aashirvaad aata aur ek liter fortune oil daal do paanch sau rupaye udhaar',
  },
  {
    id: 'tanglish-female',
    label: 'Tanglish Order (Female, ~218 Hz)',
    pitchHz: 218,
    text: 'lakshmi amma account la oru bag basmati rice rendu pack surf excel podunga upi payment pannirukanga',
  },
  {
    id: 'marathi-male',
    label: 'Marathi Restock Note (Male, ~130 Hz)',
    pitchHz: 130,
    text: 'priya deshmukh yanchya khatyat ek pack tata tea gold aani don kilo toor dal udhaar liha',
  },
];

const TEXT_SAMPLES = [
  {
    label: 'Messy Hinglish + Spoken Numbers',
    text: 'ramesh bhai ne aaj do kilo toor dal aur ek liter fortune oil liya paanch sau rupaye udhaar baki hai',
  },
  {
    label: 'Profanity Filter Safety Check',
    text: 'yeh bakwas purana stock mat bhejna customer ko fresh aashirvaad aata do bag bhejo ₹760 cash',
  },
  {
    label: 'Native Devanagari → Roman Readability',
    text: 'श्री गणेश किराना: आज शाम 7 बजे तक ताज़ा आम ₹580 दर्जन, फ्री होम डिलीवरी!',
  },
];

function engineBadgeLabel(engine: 'bhashini' | 'gemini_fallback' | 'dsp_local'): string {
  if (engine === 'bhashini') return 'BHASHINI';
  if (engine === 'dsp_local') return 'DSP / Local';
  return 'Gemini Fallback';
}

export function BhashiniSuiteView({
  bhashiniStatus,
  onStateUpdated,
  onImportSale,
}: BhashiniSuiteViewProps) {
  const [mode, setMode] = useState<LabMode>('ocr');

  // Shared 15-module stage activity map
  const [completedStages, setCompletedStages] = useState<Record<string, PipelineStageTrace>>({});
  const [speakingAudio, setSpeakingAudio] = useState(false);

  // Mode 1: Paper Bill OCR state
  const [selectedSampleBillId, setSelectedSampleBillId] = useState<string>(SAMPLE_PAPER_BILLS[0].id);
  const [billImageDataUrl, setBillImageDataUrl] = useState<string>('');
  const [billMimeType, setBillMimeType] = useState<string>('image/png');
  const [ocrTargetLang, setOcrTargetLang] = useState<string>('en');
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [importingOcr, setImportingOcr] = useState(false);
  const [ocrImportMessage, setOcrImportMessage] = useState<string | null>(null);

  // Mode 2: Voice Note 14-module pipeline state
  const [voiceTargetLang, setVoiceTargetLang] = useState<string>('en');
  const [enableDenoiser, setEnableDenoiser] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceRunning, setVoiceRunning] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [rawBars, setRawBars] = useState<number[]>(() =>
    downsampleWaveformBars(generateDemoVoicePcm(122, 2.0), 44)
  );
  const [denoisedBars, setDenoisedBars] = useState<number[]>(() => {
    const pcm = generateDemoVoicePcm(122, 2.0);
    const vad = analyzeVoiceActivity(pcm, 16000);
    const den = applySpectralNoiseGate(pcm, vad.noiseFloorRms, 16000);
    return downsampleWaveformBars(den.denoisedSamples, 44);
  });
  const [voiceResult, setVoiceResult] = useState<VoicePipelineResult | null>(null);
  const [importingVoice, setImportingVoice] = useState(false);
  const [voiceImportMessage, setVoiceImportMessage] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const recordedChunksRef = useRef<Float32Array[]>([]);

  // Mode 3: Script, Transliteration & Safety Workbench
  const [suiteText, setSuiteText] = useState(TEXT_SAMPLES[0].text);
  const [suiteTargetLang, setSuiteTargetLang] = useState('hi');
  const [translitMode, setTranslitMode] = useState<'to_native' | 'to_roman'>('to_native');
  const [suiteRunning, setSuiteRunning] = useState(false);
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [suiteResult, setSuiteResult] = useState<TextSuiteResult | null>(null);

  // Render initial sample paper bill onto Canvas once mounted
  useEffect(() => {
    const bill = SAMPLE_PAPER_BILLS.find((b) => b.id === selectedSampleBillId) ?? SAMPLE_PAPER_BILLS[0];
    setBillImageDataUrl(renderSampleBillDataUrl(bill));
    setBillMimeType('image/png');
  }, [selectedSampleBillId]);

  const recordStageTraces = (stages: PipelineStageTrace[]) => {
    setCompletedStages((prev) => {
      const next = { ...prev };
      for (const s of stages) {
        next[s.moduleCode] = s;
      }
      return next;
    });
  };

  const playAudioOrBrowserTts = async (text: string, langCode: string, audioBase64?: string, mime = 'audio/wav') => {
    if (!text.trim()) return;
    setSpeakingAudio(true);
    try {
      if (audioBase64) {
        const audio = new Audio(`data:${mime};base64,${audioBase64}`);
        audio.onended = () => setSpeakingAudio(false);
        audio.onerror = () => setSpeakingAudio(false);
        await audio.play();
        return;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = `${langCode}-IN`;
        utter.onend = () => setSpeakingAudio(false);
        utter.onerror = () => setSpeakingAudio(false);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingAudio(false);
      }
    } catch {
      setSpeakingAudio(false);
    }
  };

  // --- Mode 1 Handlers: OCR Paper Bill ---
  const handleUploadBillPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3.5 * 1024 * 1024) {
      setOcrError('Please upload an image smaller than 3.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedSampleBillId('custom');
        setBillImageDataUrl(reader.result);
        setBillMimeType(file.type || 'image/jpeg');
        setOcrError(null);
        setOcrResult(null);
        setOcrImportMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunOcrBill = async () => {
    if (!billImageDataUrl) {
      setOcrError('Select a sample paper bill or upload a bill photo first.');
      return;
    }
    setOcrError(null);
    setOcrImportMessage(null);
    setOcrRunning(true);
    try {
      const res = await fetch('/api/bhashini/ocr-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: billImageDataUrl,
          imageMimeType: billMimeType,
          targetLang: ocrTargetLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bill scan failed.');
      setOcrResult(data.result);
      recordStageTraces(data.result.stages || []);
      if (data.state) onStateUpdated(data.state);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Unable to scan paper bill.');
    } finally {
      setOcrRunning(false);
    }
  };

  const handleImportExtractedSale = async (
    sale: SuggestedBillSale,
    origin: 'ocr' | 'voice'
  ) => {
    if (origin === 'ocr') {
      setImportingOcr(true);
      setOcrImportMessage(null);
    } else {
      setImportingVoice(true);
      setVoiceImportMessage(null);
    }
    try {
      await onImportSale({
        entryType: 'sale',
        customerQuery: sale.customerName,
        items: sale.items,
        paymentMode: sale.paymentMode,
        notes: sale.notes,
      });
      const msg = `Recorded ${sale.items.length} item(s) on ${sale.customerName}'s Khata & deducted store inventory.`;
      if (origin === 'ocr') setOcrImportMessage(msg);
      else setVoiceImportMessage(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not import sale into ledger.';
      if (origin === 'ocr') setOcrError(msg);
      else setVoiceError(msg);
    } finally {
      if (origin === 'ocr') setImportingOcr(false);
      else setImportingVoice(false);
    }
  };

  // --- Mode 2 Handlers: Voice Note DSP + 14-Stage Pipeline ---
  const processCapturedPcm = async (pcm: Float32Array, sampleRate: number, fallbackSpokenText?: string) => {
    const vad = analyzeVoiceActivity(pcm, sampleRate);
    const den = applySpectralNoiseGate(pcm, vad.noiseFloorRms, sampleRate);
    const activePcm = enableDenoiser ? den.denoisedSamples : pcm;
    const pitch = estimatePitchAndGender(activePcm, sampleRate);

    setRawBars(downsampleWaveformBars(pcm, 44));
    setDenoisedBars(downsampleWaveformBars(den.denoisedSamples, 44));

    const wavBase64 = !fallbackSpokenText
      ? encodeFloat32ToWavBase64(vad.trimmedSamples.length > 0 ? vad.trimmedSamples : activePcm, sampleRate)
      : undefined;

    setVoiceError(null);
    setVoiceImportMessage(null);
    setVoiceRunning(true);
    try {
      const res = await fetch('/api/bhashini/voice-pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: wavBase64,
          audioMimeType: 'audio/wav',
          fallbackSpokenText,
          targetLang: voiceTargetLang,
          enableDenoiser,
          dspMetrics: {
            hasSpeech: vad.hasSpeech,
            speechRatioPct: vad.speechRatioPct,
            speechDurationSec: vad.speechDurationSec,
            totalDurationSec: vad.totalDurationSec,
            estimatedSnrGainDb: den.estimatedSnrGainDb,
            attenuatedFramePct: den.attenuatedFramePct,
            fundamentalHz: pitch.fundamentalHz,
            pitchGender: pitch.gender,
            pitchConfidence: pitch.confidence,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice pipeline failed.');
      setVoiceResult(data.result);
      recordStageTraces(data.result.stages || []);
      if (data.state) onStateUpdated(data.state);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Unable to process voice note.');
    } finally {
      setVoiceRunning(false);
    }
  };

  const handleToggleVoiceRecord = async () => {
    if (isRecording) {
      setIsRecording(false);
      processorRef.current?.disconnect();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      const sampleRate = audioCtxRef.current?.sampleRate || 16000;
      await audioCtxRef.current?.close().catch(() => undefined);

      const chunks = recordedChunksRef.current;
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      if (totalLen < 1600) {
        setVoiceError('Recording was too short. Speak for at least 1 second or try a counter voice sample.');
        return;
      }
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      await processCapturedPcm(merged, sampleRate);
      return;
    }

    setVoiceError(null);
    recordedChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext({ sampleRate: 16000 });
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        recordedChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      processorRef.current = processor;
      setIsRecording(true);
    } catch {
      setVoiceError('Microphone access is unavailable here. Use one of the spoken counter samples below to test the full 14-stage DSP & speech pipeline.');
    }
  };

  const handleRunVoiceSample = async (sample: (typeof VOICE_SAMPLES)[number]) => {
    const syntheticPcm = generateDemoVoicePcm(sample.pitchHz, 2.4, 16000);
    await processCapturedPcm(syntheticPcm, 16000, sample.text);
  };

  // --- Mode 3 Handler: Script, Transliteration & Safety Workbench ---
  const handleRunTextSuite = async (e: FormEvent) => {
    e.preventDefault();
    if (!suiteText.trim()) {
      setSuiteError('Enter a customer message, khata note, or store offer first.');
      return;
    }
    setSuiteError(null);
    setSuiteRunning(true);
    try {
      const res = await fetch('/api/bhashini/text-suite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: suiteText,
          targetLang: suiteTargetLang,
          transliterationMode: translitMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Language workbench run failed.');
      setSuiteResult(data.result);
      recordStageTraces(data.result.stages || []);
      if (data.state) onStateUpdated(data.state);
    } catch (err) {
      setSuiteError(err instanceof Error ? err.message : 'Unable to run language pipeline.');
    } finally {
      setSuiteRunning(false);
    }
  };

  const activeModuleCount = Object.keys(completedStages).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Paper Bill Digitizer &amp; BHASHINI 15-Module Citizen AI Lab
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Scan handwritten regional khata bills, denoise noisy counter voice notes, transliterate scripts, and screen customer messages across India&apos;s 22 scheduled languages
          </p>
        </div>

        <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3.5 py-2">
          <span className="font-medium text-slate-900">
            {bhashiniStatus.configured ? 'BHASHINI Dhruva Connected' : 'BHASHINI Ready (DSP + Gemini Fallback)'}
          </span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-mono tabular-nums">{activeModuleCount}/15 modules verified</span>
        </div>
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Citizen AI Lab workflows"
        className="inline-flex flex-wrap gap-1.5 p-1 bg-white border border-slate-200 rounded-xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'ocr'}
          onClick={() => setMode('ocr')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            mode === 'ocr'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <FileScan className="w-4 h-4" aria-hidden="true" />
          <span>Paper Bill &amp; Khata OCR</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'voice'}
          onClick={() => setMode('voice')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            mode === 'voice'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <AudioWaveform className="w-4 h-4" aria-hidden="true" />
          <span>Voice Note DSP &amp; ASR</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'text'}
          onClick={() => setMode('text')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            mode === 'text'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Languages className="w-4 h-4" aria-hidden="true" />
          <span>Script, Transliteration &amp; Safety</span>
        </button>
      </div>

      {/* MODE 1: PAPER BILL & KHATA OCR */}
      {mode === 'ocr' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section
            aria-label="Paper bill image input"
            className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Capture or Select Paper Khata / Receipt
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Runs OCR → TLD → PF → ITN → Punctuation → Transliteration → NER → NMT → TN → TTS
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {SAMPLE_PAPER_BILLS.map((bill) => (
                <button
                  key={bill.id}
                  type="button"
                  onClick={() => {
                    setSelectedSampleBillId(bill.id);
                    setOcrResult(null);
                    setOcrImportMessage(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    selectedSampleBillId === bill.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {bill.label}
                </button>
              ))}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              {billImageDataUrl ? (
                <img
                  src={billImageDataUrl}
                  alt="Paper kirana bill preview for OCR extraction"
                  className="w-full h-auto rounded border border-slate-200 bg-white"
                />
              ) : (
                <div className="h-44 flex items-center justify-center text-xs text-slate-400">
                  Loading sample bill...
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label
                  htmlFor="upload-bill-photo"
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  <span>Upload Real Bill Photo</span>
                </label>
                <input
                  id="upload-bill-photo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadBillPhoto}
                  className="sr-only"
                />
              </div>

              <div>
                <label htmlFor="ocr-target-lang" className="block text-xs font-medium text-slate-600 mb-1">
                  Translate Bill Into (NMT)
                </label>
                <select
                  id="ocr-target-lang"
                  value={ocrTargetLang}
                  onChange={(e) => setOcrTargetLang(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  <option value="en">English</option>
                  {BHASHINI_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name} — {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {ocrError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {ocrError}
              </p>
            )}

            <button
              type="button"
              disabled={ocrRunning}
              onClick={() => void handleRunOcrBill()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
            >
              {ocrRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileScan className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{ocrRunning ? 'Scanning Paper Bill...' : 'Scan & Extract Bill'}</span>
            </button>
          </section>

          <section
            aria-label="OCR extracted bill details"
            className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                2. Digitized Bill, Transliteration &amp; Ledger Import
              </h2>
              {ocrResult && (
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {ocrResult.totalLatencyMs} ms · TLD: {ocrResult.tld.langName}
                </span>
              )}
            </div>

            {!ocrResult ? (
              <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-6">
                Select a sample regional paper bill or upload a real handwritten photo, then click{' '}
                <span className="font-semibold text-slate-800">Scan &amp; Extract Bill</span> to run OCR, language detection, transliteration, entity extraction, and one-click Khata import.
              </div>
            ) : (
              <div className="space-y-4" data-testid="ocr-bill-results">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      OCR Raw Script ({ocrResult.tld.scriptName})
                    </p>
                    <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                      {ocrResult.ocrRawText}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      Transliteration (Phonetic Latin Readability)
                    </p>
                    <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {ocrResult.transliteratedText}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      NMT Translated Bill ({ocrResult.targetLang.toUpperCase()})
                    </p>
                    <p className="text-sm text-slate-900 whitespace-pre-wrap">
                      {ocrResult.translatedText}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      TN Spoken Narration Ready for Audio (TTS)
                    </p>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {ocrResult.ttsNormalizedText}
                    </p>
                    <button
                      type="button"
                      disabled={speakingAudio}
                      onClick={() =>
                        void playAudioOrBrowserTts(
                          ocrResult.ttsNormalizedText,
                          ocrResult.targetLang,
                          ocrResult.ttsAudioBase64,
                          ocrResult.ttsAudioMimeType
                        )
                      }
                      className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{speakingAudio ? 'Reading Aloud...' : 'Read Bill Aloud (TTS)'}</span>
                    </button>
                  </div>
                </div>

                {/* NER Extracted Entities */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Named Entity Recognition (NER) · Extracted Billing Fields
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ocrResult.entities.map((ent, idx) => (
                      <span
                        key={`${ent.type}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-800"
                      >
                        <span className="font-mono text-[10px] font-semibold uppercase text-blue-700">
                          {ent.type}
                        </span>
                        <span>{ent.text}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Real Store Ledger Import CTA */}
                {ocrResult.suggestedSale && (
                  <div className="p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-800 space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        Ready to Import into Live Store Ledger: {ocrResult.suggestedSale.customerName} ({ocrResult.suggestedSale.paymentMode.toUpperCase()})
                      </p>
                      <p className="text-slate-600">
                        {ocrResult.suggestedSale.items.map((i) => `${i.qty}× ${i.itemQuery}`).join(' · ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={importingOcr}
                      onClick={() => void handleImportExtractedSale(ocrResult.suggestedSale!, 'ocr')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 whitespace-nowrap"
                    >
                      {importingOcr ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Import to Store Ledger</span>
                    </button>
                  </div>
                )}

                {ocrImportMessage && (
                  <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{ocrImportMessage}</span>
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODE 2: VOICE NOTE DSP + 14-STAGE PIPELINE */}
      {mode === 'voice' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section
            aria-label="Voice note DSP recorder"
            className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Record Noisy Counter Voice Note
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Runs VAD → Denoiser → ALD → GC → ASR → ITN → Punctuation → PF → Transliteration → NER → NMT → TN → TTS
              </p>
            </div>

            {/* Waveform comparison: Raw vs Denoised DSP */}
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Acoustic Signal (Raw vs Denoised Gate)</span>
                <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableDenoiser}
                    onChange={(e) => setEnableDenoiser(e.target.checked)}
                    className="accent-blue-700"
                  />
                  <span>Denoiser On</span>
                </label>
              </div>

              <svg
                viewBox="0 0 440 64"
                className="w-full h-16"
                role="img"
                aria-label="Audio waveform comparing raw noisy capture and denoised speech signal"
              >
                {rawBars.map((h, i) => {
                  const x = i * 10 + 2;
                  const rawH = Math.max(4, Math.round(h * 56));
                  const denH = Math.max(3, Math.round((denoisedBars[i] ?? h) * 56));
                  return (
                    <g key={i}>
                      <rect
                        x={x}
                        y={32 - rawH / 2}
                        width={6}
                        height={rawH}
                        rx={2}
                        fill="#cbd5e1"
                      />
                      {enableDenoiser && (
                        <rect
                          x={x + 1}
                          y={32 - denH / 2}
                          width={4}
                          height={denH}
                          rx={1.5}
                          fill="#1d4ed8"
                        />
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            <div>
              <label htmlFor="voice-target-lang" className="block text-xs font-medium text-slate-600 mb-1">
                Target Translation &amp; TTS Reply Language
              </label>
              <select
                id="voice-target-lang"
                value={voiceTargetLang}
                onChange={(e) => setVoiceTargetLang(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="en">English</option>
                {BHASHINI_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} — {l.nativeName}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={voiceRunning}
              onClick={() => void handleToggleVoiceRecord()}
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 ${
                isRecording
                  ? 'bg-red-700 text-white hover:bg-red-800'
                  : 'bg-blue-700 text-white hover:bg-blue-800'
              }`}
            >
              {voiceRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : isRecording ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {voiceRunning
                  ? 'Running 14-Stage Voice Pipeline...'
                  : isRecording
                    ? 'Stop & Analyze Voice Note'
                    : 'Record Live Voice Note'}
              </span>
            </button>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-medium text-slate-600">
                Or test instantly with realistic counter voice samples (runs real DSP VAD + Denoiser + F0 Pitch):
              </p>
              <div className="space-y-1.5">
                {VOICE_SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    disabled={voiceRunning}
                    onClick={() => void handleRunVoiceSample(sample)}
                    className="w-full text-left px-3 py-2 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors disabled:opacity-60"
                  >
                    <span className="font-semibold text-slate-900 block">{sample.label}</span>
                    <span className="text-slate-500 line-clamp-1">&ldquo;{sample.text}&rdquo;</span>
                  </button>
                ))}
              </div>
            </div>

            {voiceError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {voiceError}
              </p>
            )}
          </section>

          <section
            aria-label="Voice pipeline telemetry and outputs"
            className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                2. Acoustic DSP, ASR &amp; Actionable Speech Output
              </h2>
              {voiceResult && (
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {voiceResult.totalLatencyMs} ms
                </span>
              )}
            </div>

            {!voiceResult ? (
              <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-6">
                Record a spoken shop note or run a counter sample on the left to inspect live{' '}
                <span className="font-semibold text-slate-800">
                  VAD, Denoiser, ALD, Gender Classification, ASR, ITN, Punctuation, PF, NER, NMT, TN, and TTS
                </span>
                .
              </div>
            ) : (
              <div className="space-y-4" data-testid="voice-pipeline-results">
                {/* 4 DSP & Acoustic Readouts */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">VAD Active Speech</p>
                    <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                      {voiceResult.vad.speechRatioPct}%
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {voiceResult.vad.speechDurationSec}s / {voiceResult.vad.totalDurationSec}s
                    </p>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Denoiser SNR Gain</p>
                    <p className="font-mono text-base font-semibold text-emerald-700 tabular-nums mt-0.5">
                      +{voiceResult.denoiser.estimatedSnrGainDb} dB
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {voiceResult.denoiser.attenuatedFramePct}% noise gated
                    </p>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">ALD Detected Lang</p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                      {voiceResult.ald.langName}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      ISO: {voiceResult.ald.langCode}
                    </p>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">GC Voice Gender</p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5 capitalize">
                      {voiceResult.gender.label}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {voiceResult.gender.fundamentalHz ? `F0 ≈ ${voiceResult.gender.fundamentalHz} Hz` : 'Voice model'}
                    </p>
                  </div>
                </div>

                {/* ASR -> ITN + Punctuation -> Native Script */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">ASR + ITN + Punctuation</p>
                    <p className="text-sm text-slate-900">{voiceResult.itnPunctuatedText}</p>
                    <p className="text-xs text-slate-500">Raw ASR: {voiceResult.asrRawText}</p>
                  </div>

                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">Native Script Transliteration</p>
                    <p className="text-sm text-slate-900">{voiceResult.transliteratedNative}</p>
                  </div>
                </div>

                {/* NMT + TN + TTS */}
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      NMT Translation ({voiceResult.targetLang.toUpperCase()}) &amp; TN Spoken Confirmation
                    </p>
                    <button
                      type="button"
                      disabled={speakingAudio}
                      onClick={() =>
                        void playAudioOrBrowserTts(
                          voiceResult.ttsNormalizedText,
                          voiceResult.targetLang,
                          voiceResult.ttsAudioBase64,
                          voiceResult.ttsAudioMimeType
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Play {voiceResult.gender.label === 'female' ? 'Female' : 'Male'} Voice (TTS)</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-900">{voiceResult.translatedText}</p>
                  <p className="text-xs text-slate-500">TN TTS Script: {voiceResult.ttsNormalizedText}</p>
                </div>

                {/* NER Entities */}
                <div className="flex flex-wrap gap-2">
                  {voiceResult.entities.map((ent, idx) => (
                    <span
                      key={`${ent.type}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-800"
                    >
                      <span className="font-mono text-[10px] font-semibold uppercase text-blue-700">
                        {ent.type}
                      </span>
                      <span>{ent.text}</span>
                    </span>
                  ))}
                </div>

                {voiceResult.suggestedSale && (
                  <div className="p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-800 space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        Extracted Action: {voiceResult.suggestedSale.customerName} ({voiceResult.suggestedSale.paymentMode.toUpperCase()})
                      </p>
                      <p className="text-slate-600">
                        {voiceResult.suggestedSale.items.map((i) => `${i.qty}× ${i.itemQuery}`).join(' · ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={importingVoice}
                      onClick={() => void handleImportExtractedSale(voiceResult.suggestedSale!, 'voice')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 whitespace-nowrap"
                    >
                      {importingVoice ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Record on Store Ledger</span>
                    </button>
                  </div>
                )}

                {voiceImportMessage && (
                  <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{voiceImportMessage}</span>
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODE 3: SCRIPT, TRANSLITERATION & SAFETY WORKBENCH */}
      {mode === 'text' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section
            aria-label="Text language pipeline input"
            className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Clean, Transliterate &amp; Moderate Store Text
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Runs TLD → PF (Profanity Filter) → ITN → Punctuation → Transliteration → NER → NMT → TN → TTS
              </p>
            </div>

            <form onSubmit={handleRunTextSuite} className="space-y-4">
              <div>
                <label htmlFor="suite-text-input" className="block text-xs font-medium text-slate-600 mb-1">
                  Messy Romanized, Native Indic, or Customer Broadcast Text
                </label>
                <textarea
                  id="suite-text-input"
                  rows={4}
                  value={suiteText}
                  onChange={(e) => setSuiteText(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {TEXT_SAMPLES.map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSuiteText(s.text)}
                      className="text-xs text-blue-700 hover:underline"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="suite-translit-mode" className="block text-xs font-medium text-slate-600 mb-1">
                    Transliteration Direction
                  </label>
                  <select
                    id="suite-translit-mode"
                    value={translitMode}
                    onChange={(e) =>
                      setTranslitMode(e.target.value === 'to_roman' ? 'to_roman' : 'to_native')
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    <option value="to_native">Roman → Native Indic Script</option>
                    <option value="to_roman">Native Indic Script → Roman</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="suite-target-lang" className="block text-xs font-medium text-slate-600 mb-1">
                    Target Language (NMT &amp; TTS)
                  </label>
                  <select
                    id="suite-target-lang"
                    value={suiteTargetLang}
                    onChange={(e) => setSuiteTargetLang(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    <option value="en">English</option>
                    {BHASHINI_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name} — {l.nativeName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {suiteError && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {suiteError}
                </p>
              )}

              <button
                type="submit"
                disabled={suiteRunning}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
              >
                {suiteRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Languages className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{suiteRunning ? 'Running 9-Stage Pipeline...' : 'Run Full Language Pipeline'}</span>
              </button>
            </form>
          </section>

          <section
            aria-label="Text language pipeline results"
            className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                2. Stage-by-Stage Language Output
              </h2>
              {suiteResult && (
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {suiteResult.totalLatencyMs} ms
                </span>
              )}
            </div>

            {!suiteResult ? (
              <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-6">
                Enter any Romanized or regional Indian note on the left and click{' '}
                <span className="font-semibold text-slate-800">Run Full Language Pipeline</span> to see live TLD, Profanity Filter, ITN, Punctuation, Transliteration, NER, NMT, TN, and TTS output.
              </div>
            ) : (
              <div className="space-y-4" data-testid="text-suite-results">
                {/* TLD & PF Top Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs font-semibold text-slate-700">TLD · Language &amp; Script</p>
                    <p className="text-sm font-semibold text-slate-900 mt-1">{suiteResult.tld.langName}</p>
                    <p className="text-xs text-slate-500">
                      Script: {suiteResult.tld.scriptName} · Confidence {Math.round(suiteResult.tld.confidence * 100)}%
                    </p>
                  </div>

                  <div
                    className={`p-3.5 rounded-lg border ${
                      suiteResult.profanityCheck.safeToBroadcast
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : 'bg-amber-50 border-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {suiteResult.profanityCheck.safeToBroadcast ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-amber-700" aria-hidden="true" />
                      )}
                      <span>PF · Profanity Filter</span>
                    </div>
                    <p className="text-xs text-slate-700 mt-1">
                      {suiteResult.profanityCheck.safeToBroadcast
                        ? 'Safe for WhatsApp receipts and customer broadcasts.'
                        : `Masked ${suiteResult.profanityCheck.flaggedCount} flagged term(s) before customer delivery.`}
                    </p>
                  </div>
                </div>

                {/* ITN + Punctuation & Transliteration */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">ITN + Punctuation</p>
                    <p className="text-sm text-slate-900">{suiteResult.punctuatedText}</p>
                  </div>

                  <div className="p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      Transliteration ({suiteResult.transliterationDirection})
                    </p>
                    <p className="text-sm text-slate-900">{suiteResult.transliteratedText}</p>
                  </div>
                </div>

                {/* NMT & TN/TTS */}
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      NMT Translation ({suiteResult.targetLang.toUpperCase()}) &amp; TN Spoken Form
                    </p>
                    <button
                      type="button"
                      disabled={speakingAudio}
                      onClick={() =>
                        void playAudioOrBrowserTts(
                          suiteResult.ttsNormalizedText,
                          suiteResult.targetLang,
                          suiteResult.ttsAudioBase64,
                          suiteResult.ttsAudioMimeType
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{speakingAudio ? 'Playing...' : 'Play Spoken Audio (TTS)'}</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-900">{suiteResult.translatedText}</p>
                  <p className="text-xs text-slate-500">TN TTS Script: {suiteResult.ttsNormalizedText}</p>
                </div>

                {/* NER tags */}
                {suiteResult.entities.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {suiteResult.entities.map((ent, idx) => (
                      <span
                        key={`${ent.type}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-800"
                      >
                        <span className="font-mono text-[10px] font-semibold uppercase text-blue-700">
                          {ent.type}
                        </span>
                        <span>{ent.text}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Unified 15-Module BHASHINI Capability Ledger */}
      <section
        aria-label="All 15 BHASHINI capabilities status matrix"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              All 15 BHASHINI Capabilities · Live Pipeline Coverage
            </h2>
            <p className="text-xs text-slate-500">
              Each module lights up with real measured latency and active engine as you scan bills, process voice notes, or normalize store text
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600 tabular-nums">
            {activeModuleCount} / 15 executed this session
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          {ALL_15_MODULES.map((mod) => {
            const trace = completedStages[mod.code];
            return (
              <div
                key={mod.code}
                className={`p-3.5 border-b border-slate-100 space-y-1 ${
                  trace ? 'bg-emerald-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-900">{mod.code}</span>
                  {trace ? (
                    <span className="font-mono text-[11px] text-emerald-700 tabular-nums">
                      {trace.latencyMs}ms
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Ready</span>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-700 truncate">{mod.name}</p>
                <p className="text-[11px] text-slate-500 line-clamp-2">
                  {trace ? `${engineBadgeLabel(trace.engine)} · ${trace.detail}` : mod.role}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
