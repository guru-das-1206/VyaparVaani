import 'dotenv/config';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  Content,
  LiveServerMessage,
  Modality,
  Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type { OfferBroadcast, StoreState, VernacularPresetId } from './src/types.ts';
import {
  applyPaymentToStore,
  applyReorderToStore,
  applySaleToStore,
  BHASHINI_LANGUAGES,
  createInitialStoreState,
  VERNACULAR_PRESETS,
} from './src/utils/storeDomain.ts';
import {
  buildCounterSystemInstruction,
  createGeminiClient,
  executeStoreTool,
  extractCleanErrorMessage,
  generateContentWithRetry,
  STORE_FUNCTION_DECLARATIONS,
} from './server/geminiTools.ts';
import {
  getBhashiniStatus,
  isSupportedBhashiniLanguage,
  synthesizeTtsWithBhashini,
  translateWithBhashiniOrFallback,
} from './server/bhashini.ts';
import {
  runOcrBillPipeline,
  runTextSuitePipeline,
  runVoiceNotePipeline,
} from './server/bhashiniSuite.ts';
import { normalizeTextForTts, runProfanityFilter } from './src/utils/bhashiniPipeline.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '6mb' }));

const ai = createGeminiClient();
let storeState: StoreState = createInitialStoreState();

const liveClients = new Set<WebSocket>();

function broadcastStateToAllWs() {
  const payload = JSON.stringify({ type: 'state_update', state: storeState });
  for (const ws of liveClients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function isValidPresetId(val: unknown): val is VernacularPresetId {
  return (
    val === 'hinglish' ||
    val === 'tanglish' ||
    val === 'benglish' ||
    val === 'marathinglish'
  );
}

// --- REST API Routes ---

app.get('/api/state', (_req, res) => {
  res.json({
    state: storeState,
    bhashini: getBhashiniStatus(),
  });
});

app.get('/api/bhashini/status', (_req, res) => {
  res.json(getBhashiniStatus());
});

app.post('/api/reset', (_req, res) => {
  storeState = createInitialStoreState();
  broadcastStateToAllWs();
  res.json({ state: storeState });
});

app.post('/api/metrics/interruption', (_req, res) => {
  storeState.metrics.interruptionsHandled += 1;
  broadcastStateToAllWs();
  res.json({ interruptionsHandled: storeState.metrics.interruptionsHandled });
});

app.post('/api/ledger/entry', (req, res) => {
  const body = req.body ?? {};
  const entryType = String(body.entryType || '');
  const customerQuery = String(body.customerQuery || '').trim();
  if (!customerQuery) {
    res.status(400).json({ error: 'Customer selection is required.' });
    return;
  }

  if (entryType === 'payment') {
    const amount = Number(body.amount);
    const paymentMode = body.paymentMode === 'cash' ? 'cash' : 'upi';
    const result = applyPaymentToStore(storeState, {
      customerQuery,
      amount,
      paymentMode,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 200) : undefined,
      source: 'manual',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'record_khata_payment',
      summary: `Manual ₹${result.transaction!.totalAmount.toLocaleString('en-IN')} ${paymentMode.toUpperCase()} payment from ${result.customer!.name}`,
      args: { customerQuery, amount, paymentMode },
      outcome: 'success',
      outcomeDetail: `New Khata balance: ₹${result.customer!.outstandingBalance.toLocaleString('en-IN')}`,
      latencyMs: 12,
      source: 'manual',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, result, state: storeState });
    return;
  }

  if (entryType === 'sale') {
    const items = Array.isArray(body.items) ? body.items : [];
    const paymentMode =
      body.paymentMode === 'cash' || body.paymentMode === 'upi' ? body.paymentMode : 'udhaar';
    const result = applySaleToStore(storeState, {
      customerQuery,
      items: items.map((i: Record<string, unknown>) => ({
        itemQuery: String(i.itemQuery || ''),
        qty: Number(i.qty) || 1,
      })),
      paymentMode,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 200) : undefined,
      source: 'manual',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'record_sale_and_ledger',
      summary: `Manual ₹${result.transaction!.totalAmount.toLocaleString('en-IN')} ${paymentMode.toUpperCase()} sale for ${result.customer!.name}`,
      args: { customerQuery, items, paymentMode },
      outcome: result.creditWarning ? 'warning' : 'success',
      outcomeDetail:
        result.creditWarning ||
        `Updated Khata balance: ₹${result.customer!.outstandingBalance.toLocaleString('en-IN')}`,
      latencyMs: 14,
      source: 'manual',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, result, state: storeState });
    return;
  }

  res.status(400).json({ error: 'entryType must be "sale" or "payment".' });
});

app.post('/api/inventory/adjust', (req, res) => {
  const itemId = String(req.body?.itemId || '').trim();
  const delta = Math.round(Number(req.body?.delta));
  if (!itemId || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 500) {
    res.status(400).json({ error: 'Valid itemId and non-zero delta (-500..500) required.' });
    return;
  }
  const item = storeState.inventory.find((i) => i.id === itemId);
  if (!item) {
    res.status(404).json({ error: 'Inventory SKU not found.' });
    return;
  }
  item.stockQty = Math.max(0, item.stockQty + delta);
  broadcastStateToAllWs();
  res.json({ ok: true, item, state: storeState });
});

app.post('/api/reorders', (req, res) => {
  const itemQuery = String(req.body?.itemQuery || '').trim();
  const orderQty = Number(req.body?.orderQty);
  const result = applyReorderToStore(storeState, {
    itemQuery,
    orderQty,
    source: 'manual',
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  storeState.actionTrace.unshift({
    id: `act-${Date.now()}`,
    timestampIso: new Date().toISOString(),
    toolName: 'create_supplier_reorder',
    summary: `Placed PO ${result.reorder!.id} for ${result.reorder!.orderQty} ${result.reorder!.unit} ${result.reorder!.itemName}`,
    args: { itemQuery, orderQty },
    outcome: 'success',
    outcomeDetail: `Supplier: ${result.reorder!.supplierName}`,
    latencyMs: 10,
    source: 'manual',
  });
  broadcastStateToAllWs();
  res.json({ ok: true, reorder: result.reorder, state: storeState });
});

/**
 * Vernacular Command Agent Endpoint:
 * Uses Gemini 4 Hydrogen with the exact same backend tool declarations as Gemini Live,
 * providing full multi-step reasoning + real backend mutations when typing or clicking
 * quick vernacular test scenarios without an active microphone session.
 */
app.post('/api/agent/command', async (req, res) => {
  const startedAt = Date.now();
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  const presetId: VernacularPresetId = isValidPresetId(req.body?.presetId)
    ? req.body.presetId
    : 'hinglish';

  if (!text) {
    res.status(400).json({ error: 'Please speak or enter a vernacular counter command.' });
    return;
  }

  try {
    const preset = VERNACULAR_PRESETS.find((p) => p.id === presetId) ?? VERNACULAR_PRESETS[0];
    if (!storeState.metrics.languagesUsed.includes(preset.defaultTargetLang)) {
      storeState.metrics.languagesUsed.push(preset.defaultTargetLang);
    }

    const systemInstruction = buildCounterSystemInstruction(storeState, presetId);
    const contents: Content[] = [{ role: 'user', parts: [{ text }] }];
    const executedTools: string[] = [];

    let finalReply = '';
    for (let step = 0; step < 4; step++) {
      const response = await generateContentWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [{ functionDeclarations: STORE_FUNCTION_DECLARATIONS }],
        },
      });

      const functionCalls = response.functionCalls;
      if (functionCalls && functionCalls.length > 0) {
        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) {
          contents.push(modelContent);
        }

        const responseParts: Part[] = [];
        for (const call of functionCalls) {
          const toolName = call.name || '';
          const args = (call.args ?? {}) as Record<string, unknown>;
          executedTools.push(toolName);
          const { toolResponse } = await executeStoreTool(
            ai,
            storeState,
            toolName,
            args,
            'gemini_agent'
          );
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: toolResponse,
            },
          });
        }

        contents.push({ role: 'user', parts: responseParts });
      } else {
        finalReply = (response.text || '').trim();
        break;
      }
    }

    const latencyMs = Date.now() - startedAt;
    storeState.metrics.totalVoiceTurns += 1;
    storeState.metrics.latencySamplesMs.push(latencyMs);
    if (storeState.metrics.latencySamplesMs.length > 30) {
      storeState.metrics.latencySamplesMs.shift();
    }

    broadcastStateToAllWs();
    res.json({
      ok: true,
      replyText: finalReply || 'Done! Store ledger and inventory updated.',
      toolNames: executedTools,
      latencyMs,
      state: storeState,
    });
  } catch (err) {
    const message = extractCleanErrorMessage(err, 'Gemini agent execution failed.');
    res.status(502).json({ error: message });
  }
});

app.post('/api/bhashini/translate', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  const sourceLang = String(req.body?.sourceLang || 'en').trim().toLowerCase();
  const targetLang = String(req.body?.targetLang || 'hi').trim().toLowerCase();

  if (!text || text.length > 2000) {
    res.status(400).json({ error: 'Text must be between 1 and 2000 characters.' });
    return;
  }
  if (!isSupportedBhashiniLanguage(sourceLang) || !isSupportedBhashiniLanguage(targetLang)) {
    res.status(400).json({ error: 'Unsupported Indian language code.' });
    return;
  }

  try {
    const result = await translateWithBhashiniOrFallback(ai, {
      text,
      sourceLang,
      targetLang,
    });
    if (!storeState.metrics.languagesUsed.includes(targetLang)) {
      storeState.metrics.languagesUsed.push(targetLang);
    }
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'bhashini_translate',
      summary: `Localized customer message (${sourceLang.toUpperCase()} → ${targetLang.toUpperCase()})`,
      args: { sourceLang, targetLang },
      outcome: 'success',
      outcomeDetail:
        result.engine === 'bhashini'
          ? 'BHASHINI Dhruva NMT inference'
          : 'Gemini vernacular fallback',
      latencyMs: result.latencyMs,
      source: 'bhashini',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, ...result, state: storeState });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Translation failed.',
    });
  }
});

app.post('/api/bhashini/tts', async (req, res) => {
  const rawText = String(req.body?.text || '').trim();
  const langCode = String(req.body?.langCode || 'hi').trim().toLowerCase();
  const gender = req.body?.gender === 'male' ? 'male' : 'female';

  if (!rawText || rawText.length > 800) {
    res.status(400).json({ error: 'TTS text must be between 1 and 800 characters.' });
    return;
  }
  if (!isSupportedBhashiniLanguage(langCode)) {
    res.status(400).json({ error: 'Unsupported language code for TTS.' });
    return;
  }

  // Apply Profanity Filter (PF) + Text Normalization (TN) before speech synthesis
  const pf = runProfanityFilter(rawText);
  const normalizedText = normalizeTextForTts(pf.cleanText);
  const result = await synthesizeTtsWithBhashini({ text: normalizedText, langCode, gender });
  res.json({ ok: true, normalizedText, ...result });
});

app.post('/api/bhashini/ocr-bill', async (req, res) => {
  const imageBase64 = String(req.body?.imageBase64 || '').trim();
  const imageMimeType = String(req.body?.imageMimeType || 'image/png').trim();
  const targetLang = String(req.body?.targetLang || 'en').trim().toLowerCase();

  if (!imageBase64 || imageBase64.length > 5_000_000) {
    res.status(400).json({ error: 'Please upload or select a bill image (max 4MB).' });
    return;
  }
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(imageMimeType)) {
    res.status(400).json({ error: 'Supported bill image formats: PNG, JPEG, or WebP.' });
    return;
  }

  try {
    const result = await runOcrBillPipeline(ai, storeState, {
      imageBase64,
      imageMimeType,
      targetLang,
    });
    if (!storeState.metrics.languagesUsed.includes(result.tld.langCode)) {
      storeState.metrics.languagesUsed.push(result.tld.langCode);
    }
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'bhashini_ocr_bill',
      summary: `Scanned paper bill (${result.tld.langCode.toUpperCase()} → ${result.targetLang.toUpperCase()})`,
      args: { detectedLang: result.tld.langCode, entityCount: result.entities.length },
      outcome: 'success',
      outcomeDetail: `OCR + TLD + Transliteration + NER (${result.entities.length} entities)`,
      latencyMs: result.totalLatencyMs,
      source: 'bhashini',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, result, state: storeState });
  } catch (err) {
    res.status(502).json({
      error: extractCleanErrorMessage(err, 'Paper bill OCR pipeline failed.'),
    });
  }
});

app.post('/api/bhashini/voice-pipeline', async (req, res) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : undefined;
  const audioMimeType = typeof req.body?.audioMimeType === 'string' ? req.body.audioMimeType.trim() : 'audio/wav';
  const fallbackSpokenText =
    typeof req.body?.fallbackSpokenText === 'string'
      ? req.body.fallbackSpokenText.trim().slice(0, 800)
      : undefined;
  const targetLang = String(req.body?.targetLang || 'en').trim().toLowerCase();
  const enableDenoiser = req.body?.enableDenoiser !== false;
  const dspMetrics = typeof req.body?.dspMetrics === 'object' && req.body.dspMetrics ? req.body.dspMetrics : undefined;

  if (!audioBase64 && !fallbackSpokenText) {
    res.status(400).json({ error: 'Record a voice note or choose a spoken sample first.' });
    return;
  }
  if (audioBase64 && audioBase64.length > 5_000_000) {
    res.status(400).json({ error: 'Audio recording exceeds 4MB limit.' });
    return;
  }

  try {
    const result = await runVoiceNotePipeline(ai, storeState, {
      audioBase64,
      audioMimeType,
      fallbackSpokenText,
      targetLang,
      enableDenoiser,
      dspMetrics,
    });
    if (!storeState.metrics.languagesUsed.includes(result.ald.langCode)) {
      storeState.metrics.languagesUsed.push(result.ald.langCode);
    }
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'bhashini_voice_pipeline',
      summary: `Processed voice note (${result.ald.langCode.toUpperCase()} · ${result.gender.label})`,
      args: { lang: result.ald.langCode, gender: result.gender.label, denoiser: enableDenoiser },
      outcome: result.profanityCheck.safeToBroadcast ? 'success' : 'warning',
      outcomeDetail: `VAD + Denoiser + ALD + GC + ASR + ITN + NER (${result.entities.length} entities)`,
      latencyMs: result.totalLatencyMs,
      source: 'bhashini',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, result, state: storeState });
  } catch (err) {
    res.status(502).json({
      error: extractCleanErrorMessage(err, 'Voice note pipeline failed.'),
    });
  }
});

app.post('/api/bhashini/text-suite', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  const targetLang = String(req.body?.targetLang || 'hi').trim().toLowerCase();
  const transliterationMode = req.body?.transliterationMode === 'to_roman' ? 'to_roman' : 'to_native';

  if (!text || text.length > 1500) {
    res.status(400).json({ error: 'Enter between 1 and 1500 characters to run the language pipeline.' });
    return;
  }

  try {
    const result = await runTextSuitePipeline(ai, storeState, {
      text,
      targetLang,
      transliterationMode,
    });
    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'bhashini_text_suite',
      summary: `Ran 9-stage text pipeline (${result.tld.langCode.toUpperCase()} → ${result.targetLang.toUpperCase()})`,
      args: { transliterationMode, targetLang },
      outcome: result.profanityCheck.safeToBroadcast ? 'success' : 'warning',
      outcomeDetail: result.profanityCheck.safeToBroadcast
        ? `TLD + PF + ITN + Transliteration + NMT + TN`
        : `Profanity Filter masked ${result.profanityCheck.flaggedCount} term(s)`,
      latencyMs: result.totalLatencyMs,
      source: 'bhashini',
    });
    broadcastStateToAllWs();
    res.json({ ok: true, result, state: storeState });
  } catch (err) {
    res.status(502).json({
      error: extractCleanErrorMessage(err, 'Text language pipeline failed.'),
    });
  }
});

app.post('/api/outreach/offer', async (req, res) => {
  const rawSpokenInputRaw = String(req.body?.rawSpokenInput || '').trim().slice(0, 600);
  const pfOffer = runProfanityFilter(rawSpokenInputRaw);
  const rawSpokenInput = pfOffer.cleanText;
  const rawTargetLangs = Array.isArray(req.body?.targetLanguages)
    ? req.body.targetLanguages.map((l: unknown) => String(l).toLowerCase())
    : ['hi', 'ta', 'mr'];

  const targetLanguages = Array.from(
    new Set(rawTargetLangs.filter((code: string) => isSupportedBhashiniLanguage(code)))
  ).slice(0, 4) as string[];

  if (!rawSpokenInput) {
    res.status(400).json({ error: 'Please speak or enter a daily store offer note.' });
    return;
  }
  if (targetLanguages.length === 0) {
    res.status(400).json({ error: 'Select at least one target Indian language.' });
    return;
  }

  try {
    const startedAt = Date.now();
    const curatedResp = await generateContentWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      contents: `A neighborhood Indian kirana store owner (${storeState.storeName}) spoke this raw daily offer note:\n"${rawSpokenInput}"\n\nTurn it into a clean, trustworthy English WhatsApp broadcast headline (max 8 words) and short body copy (max 35 words) suitable for translation into regional Indian languages.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headlineEn: { type: Type.STRING },
            bodyEn: { type: Type.STRING },
          },
          required: ['headlineEn', 'bodyEn'],
        },
      },
    });

    const parsed = JSON.parse((curatedResp.text || '{}').trim()) as {
      headlineEn?: string;
      bodyEn?: string;
    };
    const headlineEn = (parsed.headlineEn || 'Today at Shree Ganesh Kirana').trim();
    const bodyEn = (parsed.bodyEn || rawSpokenInput).trim();
    const fullEnglishOffer = `${headlineEn}\n${bodyEn}\n— ${storeState.storeName}`;

    const translations = await Promise.all(
      targetLanguages.map(async (langCode) => {
        const tr = await translateWithBhashiniOrFallback(ai, {
          text: fullEnglishOffer,
          sourceLang: 'en',
          targetLang: langCode,
        });
        const tts = await synthesizeTtsWithBhashini({
          text: tr.translatedText,
          langCode,
        });
        const langMeta = BHASHINI_LANGUAGES.find((l) => l.code === langCode);
        if (!storeState.metrics.languagesUsed.includes(langCode)) {
          storeState.metrics.languagesUsed.push(langCode);
        }
        return {
          langCode,
          langName: langMeta ? `${langMeta.name} (${langMeta.nativeName})` : langCode,
          translatedText: tr.translatedText,
          engine: tr.engine,
          audioBase64: tts.audioBase64,
          audioMimeType: tts.audioMimeType,
        };
      })
    );

    const offer: OfferBroadcast = {
      id: `offer-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      rawSpokenInput,
      headlineEn,
      bodyEn,
      translations,
    };

    storeState.offers.unshift(offer);
    if (storeState.offers.length > 10) storeState.offers.length = 10;

    storeState.actionTrace.unshift({
      id: `act-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      toolName: 'curate_offer_broadcast',
      summary: `Curated daily offer into ${translations.length} Indian language(s)`,
      args: { targetLanguages },
      outcome: 'success',
      outcomeDetail: headlineEn,
      latencyMs: Date.now() - startedAt,
      source: 'bhashini',
    });

    broadcastStateToAllWs();
    res.json({ ok: true, offer, state: storeState });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Offer curation failed.',
    });
  }
});

// --- HTTP Server + Gemini Live API WebSocket Bridge ---

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/live' });

wss.on('connection', async (clientWs, req) => {
  liveClients.add(clientWs);

  const reqUrl = new URL(req.url || '/ws/live', `http://${req.headers.host || 'localhost'}`);
  const presetParam = reqUrl.searchParams.get('preset');
  const presetId: VernacularPresetId = isValidPresetId(presetParam) ? presetParam : 'hinglish';

  const preset = VERNACULAR_PRESETS.find((p) => p.id === presetId) ?? VERNACULAR_PRESETS[0];
  if (!storeState.metrics.languagesUsed.includes(preset.defaultTargetLang)) {
    storeState.metrics.languagesUsed.push(preset.defaultTargetLang);
  }

  let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
  let closed = false;
  let turnInputTimestamp = 0;
  let firstAudioSentForTurn = false;

  const safeSend = (obj: Record<string, unknown>) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(obj));
    }
  };

  try {
    liveSession = await ai.live.connect({
      model: 'gemini-3.8-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: STORE_FUNCTION_DECLARATIONS }],
        systemInstruction: buildCounterSystemInstruction(storeState, presetId),
      },
      callbacks: {
        onopen: () => {
          safeSend({
            type: 'live_ready',
            model: 'gemini-3.8-live',
            presetId,
            state: storeState,
          });
        },
        onmessage: async (message: LiveServerMessage) => {
          if (closed) return;

          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            turnInputTimestamp = Date.now();
            firstAudioSentForTurn = false;
            safeSend({
              type: 'input_transcript',
              text: content.inputTranscription.text,
            });
          }

          if (content?.outputTranscription?.text) {
            safeSend({
              type: 'output_transcript',
              text: content.outputTranscription.text,
            });
          }

          if (content?.interrupted) {
            storeState.metrics.interruptionsHandled += 1;
            safeSend({
              type: 'interrupted',
              interruptionsHandled: storeState.metrics.interruptionsHandled,
              state: storeState,
            });
          }

          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              let measuredLatencyMs: number | undefined;
              if (!firstAudioSentForTurn && turnInputTimestamp > 0) {
                measuredLatencyMs = Math.max(40, Date.now() - turnInputTimestamp);
                firstAudioSentForTurn = true;
                storeState.metrics.latencySamplesMs.push(measuredLatencyMs);
                if (storeState.metrics.latencySamplesMs.length > 30) {
                  storeState.metrics.latencySamplesMs.shift();
                }
              }
              safeSend({
                type: 'audio',
                data: part.inlineData.data,
                latencyMs: measuredLatencyMs,
              });
            }
          }

          if (content?.turnComplete) {
            storeState.metrics.totalVoiceTurns += 1;
            firstAudioSentForTurn = false;
            safeSend({
              type: 'turn_complete',
              state: storeState,
            });
          }

          // Real-time Gemini Live tool calling -> Backend mutations
          const calls = message.toolCall?.functionCalls ?? [];
          if (calls.length > 0 && liveSession) {
            const functionResponses = [];
            for (const call of calls) {
              const toolName = call.name || '';
              const args = (call.args ?? {}) as Record<string, unknown>;
              safeSend({ type: 'tool_started', toolName, args });

              const { toolResponse, trace } = await executeStoreTool(
                ai,
                storeState,
                toolName,
                args,
                'gemini_live'
              );
              safeSend({ type: 'tool_completed', trace, state: storeState });
              broadcastStateToAllWs();

              functionResponses.push({
                id: call.id,
                name: toolName,
                response: toolResponse,
              });
            }

            liveSession.sendToolResponse({ functionResponses });
          }
        },
        onerror: (err: unknown) => {
          safeSend({
            type: 'error',
            message: err instanceof Error ? err.message : 'Gemini Live session error.',
          });
        },
        onclose: () => {
          if (!closed) {
            safeSend({ type: 'live_closed' });
          }
        },
      },
    });
  } catch (err) {
    safeSend({
      type: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Unable to connect to Gemini Live API. Check GEMINI_API_KEY in Secrets.',
    });
  }

  clientWs.on('message', (raw) => {
    if (!liveSession || closed) return;
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        audio?: string;
        text?: string;
      };
      if (msg.type === 'audio' && typeof msg.audio === 'string') {
        liveSession.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
        turnInputTimestamp = Date.now();
        firstAudioSentForTurn = false;
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 800) }] }],
          turnComplete: true,
        });
      } else if (msg.type === 'manual_interrupt') {
        storeState.metrics.interruptionsHandled += 1;
        safeSend({
          type: 'interrupted',
          interruptionsHandled: storeState.metrics.interruptionsHandled,
          state: storeState,
        });
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  clientWs.on('close', () => {
    closed = true;
    liveClients.delete(clientWs);
    try {
      liveSession?.close();
    } catch {
      // ignore
    }
  });
});

// --- Frontend Serving (Vite Dev Middleware vs Production Dist) ---

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VyaparVaani server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
