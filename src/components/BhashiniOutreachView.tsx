import { FormEvent, useEffect, useRef, useState } from 'react';
import { Check, Copy, Languages, Loader2, Megaphone, Mic, MicOff, Volume2 } from 'lucide-react';
import type { StoreState } from '../types';
import { BHASHINI_LANGUAGES, buildCustomerReceiptTextEn } from '../utils/storeDomain';

interface BhashiniStatusInfo {
  configured: boolean;
  hasUserId: boolean;
  hasApiKey: boolean;
  inferenceHost: string;
  supportedLanguageCount: number;
}

interface BhashiniOutreachViewProps {
  storeState: StoreState;
  bhashiniStatus: BhashiniStatusInfo;
  preselectedCustomerId: string | null;
  onStateUpdated: (state: StoreState) => void;
}

const SAMPLE_OFFERS = [
  'Aaj fresh Ratnagiri Alphonso aam aaya hai, ₹580 dozen. Shaam 7 baje tak free home delivery!',
  'Weekend family combo: 5kg Aashirvaad atta + 1L Fortune oil sirf ₹399 mein, limited stock.',
  'Innaiku fresh idli rice & toor dal offer irukku — ₹1000 mela bill-ku free delivery.',
];

export function BhashiniOutreachView({
  storeState,
  bhashiniStatus,
  preselectedCustomerId,
  onStateUpdated,
}: BhashiniOutreachViewProps) {
  const initialCustomer =
    storeState.customers.find((c) => c.id === preselectedCustomerId) ?? storeState.customers[0];

  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomer?.id ?? '');
  const [targetLang, setTargetLang] = useState(initialCustomer?.preferredLanguage ?? 'hi');
  const [sourceMessage, setSourceMessage] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [translationMeta, setTranslationMeta] = useState<{
    engine: string;
    latencyMs: number;
    note?: string;
  } | null>(null);
  const [translating, setTranslating] = useState(false);
  const [speakingAudio, setSpeakingAudio] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  // Bonus Extension: Spoken Daily Offer -> Multi-Language Broadcast
  const [offerInput, setOfferInput] = useState(SAMPLE_OFFERS[0]);
  const [offerLangs, setOfferLangs] = useState<string[]>(['hi', 'ta', 'mr']);
  const [curatingOffer, setCuratingOffer] = useState(false);
  const [isDictatingOffer, setIsDictatingOffer] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (preselectedCustomerId) {
      const cust = storeState.customers.find((c) => c.id === preselectedCustomerId);
      if (cust) {
        setSelectedCustomerId(cust.id);
        setTargetLang(cust.preferredLanguage);
      }
    }
  }, [preselectedCustomerId, storeState.customers]);

  useEffect(() => {
    const cust = storeState.customers.find((c) => c.id === selectedCustomerId);
    if (cust) {
      const latestTxn = storeState.transactions.find((t) => t.customerId === cust.id);
      setSourceMessage(buildCustomerReceiptTextEn(storeState.storeName, cust, latestTxn));
    }
  }, [selectedCustomerId, storeState]);

  const handleCustomerChange = (id: string) => {
    setSelectedCustomerId(id);
    const cust = storeState.customers.find((c) => c.id === id);
    if (cust) {
      setTargetLang(cust.preferredLanguage);
    }
    setTranslatedText('');
    setTranslationMeta(null);
  };

  const handleTranslateReceipt = async (e: FormEvent) => {
    e.preventDefault();
    if (!sourceMessage.trim()) {
      setReceiptError('Enter a receipt or UPI reminder message to localize.');
      return;
    }
    setReceiptError(null);
    setTranslating(true);
    try {
      const res = await fetch('/api/bhashini/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sourceMessage,
          sourceLang: 'en',
          targetLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Translation request failed.');
      }
      setTranslatedText(data.translatedText);
      setTranslationMeta({
        engine: data.engine === 'bhashini' ? 'BHASHINI Dhruva NMT' : 'Gemini 22-Lang Fallback',
        latencyMs: data.latencyMs,
        note: data.note,
      });
      if (data.state) onStateUpdated(data.state);
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : 'Unable to localize receipt.');
    } finally {
      setTranslating(false);
    }
  };

  const playLocalizedAudio = async (text: string, langCode: string, audioBase64?: string) => {
    if (!text.trim()) return;
    setSpeakingAudio(true);
    try {
      let b64 = audioBase64;
      let mime = 'audio/wav';
      if (!b64) {
        const res = await fetch('/api/bhashini/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, langCode }),
        });
        const data = await res.json();
        if (data.audioBase64) {
          b64 = data.audioBase64;
          mime = data.audioMimeType || 'audio/wav';
        }
      }

      if (b64) {
        const audio = new Audio(`data:${mime};base64,${b64}`);
        audio.onended = () => setSpeakingAudio(false);
        audio.onerror = () => setSpeakingAudio(false);
        await audio.play();
        return;
      }

      // Graceful browser speech synthesis fallback when BHASHINI TTS audio isn't returned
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

  const copyToClipboard = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore
    }
  };

  const toggleOfferLang = (code: string) => {
    setOfferLangs((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((c) => c !== code) : prev;
      }
      if (prev.length >= 4) return prev;
      return [...prev, code];
    });
  };

  const toggleDictateOffer = () => {
    if (isDictatingOffer) {
      speechRecRef.current?.stop();
      speechRecRef.current = null;
      setIsDictatingOffer(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setOfferError('Browser speech dictation is unavailable here—type the offer or speak it on Counter Desk.');
      return;
    }
    setOfferError(null);
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript?.trim();
      if (spoken) setOfferInput(spoken);
    };
    rec.onerror = () => {
      setOfferError('Could not capture voice note. Check microphone permissions or type below.');
      setIsDictatingOffer(false);
    };
    rec.onend = () => {
      setIsDictatingOffer(false);
      speechRecRef.current = null;
    };
    speechRecRef.current = rec;
    setIsDictatingOffer(true);
    rec.start();
  };

  const handleCurateOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!offerInput.trim()) {
      setOfferError('Enter or dictate a short store offer note first.');
      return;
    }
    setOfferError(null);
    setCuratingOffer(true);
    try {
      const res = await fetch('/api/outreach/offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawSpokenInput: offerInput,
          targetLanguages: offerLangs,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Offer localization failed.');
      }
      if (data.state) onStateUpdated(data.state);
    } catch (err) {
      setOfferError(err instanceof Error ? err.message : 'Unable to curate offer broadcast.');
    } finally {
      setCuratingOffer(false);
    }
  };

  const selectedLangMeta = BHASHINI_LANGUAGES.find((l) => l.code === targetLang);

  return (
    <div className="space-y-6">
      {/* Header + Transparent Engine Context */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            BHASHINI 22-Language Outreach & Broadcast Studio
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Instant regional WhatsApp bills, UPI khata reminders, and spoken daily store offers across India&apos;s 22 scheduled languages
          </p>
        </div>

        <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3.5 py-2">
          <span className="font-medium text-slate-900">
            {bhashiniStatus.configured ? 'BHASHINI Dhruva Active' : 'BHASHINI Ready (Fallback Active)'}
          </span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span>{bhashiniStatus.inferenceHost}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span>{bhashiniStatus.supportedLanguageCount} languages</span>
        </div>
      </div>

      {/* Two-column workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 6 cols: Customer Digital Receipt & UPI Reminder Localizer */}
        <section
          aria-label="Customer vernacular receipt localizer"
          className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Customer Khata Receipt & UPI Reminder
            </h2>
          </div>

          <form onSubmit={handleTranslateReceipt} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label htmlFor="bhashini-customer-select" className="block text-xs font-medium text-slate-600 mb-1">
                  Customer Account
                </label>
                <select
                  id="bhashini-customer-select"
                  value={selectedCustomerId}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {storeState.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Due ₹{c.outstandingBalance})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="bhashini-lang-select" className="block text-xs font-medium text-slate-600 mb-1">
                  Target Language (22 Indic)
                </label>
                <select
                  id="bhashini-lang-select"
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {BHASHINI_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name} — {lang.nativeName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="receipt-source-text" className="block text-xs font-medium text-slate-600 mb-1">
                Base Receipt / UPI Reminder Message (English)
              </label>
              <textarea
                id="receipt-source-text"
                rows={3}
                value={sourceMessage}
                onChange={(e) => setSourceMessage(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
              />
            </div>

            {receiptError && (
              <p role="alert" className="text-xs text-red-700">
                {receiptError}
              </p>
            )}

            <button
              type="submit"
              disabled={translating}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
            >
              {translating ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Languages className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {translating
                  ? 'Localizing...'
                  : `Localize into ${selectedLangMeta?.name || targetLang}`}
              </span>
            </button>
          </form>

          {translatedText && (
            <div className="pt-4 border-t border-slate-200 space-y-3" data-testid="localized-receipt-preview">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-900">
                  WhatsApp Preview ({selectedLangMeta?.name} · {selectedLangMeta?.nativeName})
                </span>
                {translationMeta && (
                  <span className="font-mono tabular-nums">
                    {translationMeta.engine} · {translationMeta.latencyMs} ms
                  </span>
                )}
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                {translatedText}
              </div>

              {translationMeta?.note && (
                <p className="text-xs text-slate-500">{translationMeta.note}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={speakingAudio}
                  onClick={() => playLocalizedAudio(translatedText, targetLang)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <Volume2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  <span>{speakingAudio ? 'Playing Voice Note...' : 'Play Audio Receipt'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => copyToClipboard('receipt', translatedText)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg"
                >
                  {copiedId === 'receipt' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  )}
                  <span>{copiedId === 'receipt' ? 'Copied' : 'Copy for WhatsApp'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right 6 cols: Bonus Extension — Spoken Daily Offer -> Multi-Language WhatsApp Broadcast */}
        <section
          aria-label="Spoken daily offer broadcast curator"
          className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Spoken Daily Offer → Neighborhood Broadcast
            </h2>
          </div>

          <p className="text-xs text-slate-500">
            Capture a 10-second spoken shopkeeper update and automatically curate + localize shareable
            WhatsApp promo cards & regional voice notes for diverse neighborhood customers.
          </p>

          <form onSubmit={handleCurateOffer} className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="offer-spoken-input" className="block text-xs font-medium text-slate-600">
                  Shopkeeper Spoken Note (Hinglish / Tanglish / Regional)
                </label>
                <button
                  type="button"
                  onClick={toggleDictateOffer}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    isDictatingOffer
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {isDictatingOffer ? (
                    <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  )}
                  <span>{isDictatingOffer ? 'Stop Recording' : 'Record Offer'}</span>
                </button>
              </div>
              <textarea
                id="offer-spoken-input"
                rows={2}
                value={offerInput}
                onChange={(e) => setOfferInput(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
              />
              <div className="mt-1.5 flex flex-wrap gap-2">
                {SAMPLE_OFFERS.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setOfferInput(sample)}
                    className="text-xs text-blue-700 hover:underline"
                  >
                    Sample {idx + 1}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Broadcast Languages (select up to 4)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {BHASHINI_LANGUAGES.slice(0, 10).map((lang) => {
                  const selected = offerLangs.includes(lang.code);
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => toggleOfferLang(lang.code)}
                      aria-pressed={selected}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                      }`}
                    >
                      {lang.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {offerError && (
              <p role="alert" className="text-xs text-red-700">
                {offerError}
              </p>
            )}

            <button
              type="submit"
              disabled={curatingOffer}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-60"
            >
              {curatingOffer ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Megaphone className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{curatingOffer ? 'Curating Broadcast...' : 'Curate & Localize Offer'}</span>
            </button>
          </form>

          {/* Generated Broadcast Cards */}
          {storeState.offers.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-4" data-testid="offer-broadcast-results">
              {storeState.offers.slice(0, 1).map((offer) => (
                <div key={offer.id} className="space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{offer.headlineEn}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{offer.bodyEn}</p>
                  </div>

                  <div className="space-y-2.5">
                    {offer.translations.map((tr) => (
                      <div
                        key={tr.langCode}
                        className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">{tr.langName}</span>
                          <span className="text-slate-500 font-mono">
                            {tr.engine === 'bhashini' ? 'BHASHINI' : 'Gemini Fallback'}
                          </span>
                        </div>
                        <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {tr.translatedText}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              playLocalizedAudio(tr.translatedText, tr.langCode, tr.audioBase64)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                          >
                            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Play Voice Broadcast</span>
                          </button>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(`${offer.id}-${tr.langCode}`, tr.translatedText)}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            {copiedId === `${offer.id}-${tr.langCode}` ? 'Copied' : 'Copy Text'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
