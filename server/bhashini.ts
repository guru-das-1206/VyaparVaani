import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { BHASHINI_LANGUAGES } from '../src/utils/storeDomain.ts';

const ALLOWED_BHASHINI_HOSTS = new Set([
  'dhruva-api.bhashini.gov.in',
  'meity-auth.ulcacontrib.org',
  'bhashini.gov.in',
  'api.bhashini.gov.in',
]);

const DEFAULT_INFERENCE_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/pipeline';
const PIPELINE_CONFIG_URL = 'https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline';
const DEFAULT_MEITY_PIPELINE_ID = '64392f96daac500b55c543cd';

export interface BhashiniStatus {
  configured: boolean;
  hasUserId: boolean;
  hasApiKey: boolean;
  authMode: 'direct_or_handshake' | 'unconfigured';
  inferenceHost: string;
  supportedLanguageCount: number;
}

export interface TranslationResult {
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  engine: 'bhashini' | 'gemini_fallback';
  latencyMs: number;
  note?: string;
}

export interface TtsResult {
  audioBase64?: string;
  audioMimeType?: string;
  engine: 'bhashini' | 'browser_speech_fallback';
  latencyMs: number;
  note?: string;
}

interface CachedPipelineConfig {
  callbackUrl: string;
  authHeaderName: string;
  authHeaderValue: string;
  serviceId: string;
  expiresAt: number;
}

const pipelineCache = new Map<string, CachedPipelineConfig>();

function validateBhashiniUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol === 'https:' &&
      (ALLOWED_BHASHINI_HOSTS.has(parsed.hostname) || parsed.hostname.endsWith('.bhashini.gov.in'))
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function getSafeInferenceUrl(): string {
  const raw = (process.env.BHASHINI_INFERENCE_URL || '').trim();
  if (!raw) return DEFAULT_INFERENCE_URL;
  return validateBhashiniUrl(raw) || DEFAULT_INFERENCE_URL;
}

export function getBhashiniCredentials() {
  const userId = (process.env.BHASHINI_USER_ID || '').trim();
  const apiKey = (process.env.BHASHINI_API_KEY || '').trim();
  const secretId = (process.env.BHASHINI_SECRET_ID || '').trim();
  const pipelineId = (process.env.BHASHINI_PIPELINE_ID || '').trim() || DEFAULT_MEITY_PIPELINE_ID;
  const primaryKey = apiKey || secretId;
  return { userId, apiKey, secretId, primaryKey, pipelineId };
}

export function getBhashiniStatus(): BhashiniStatus {
  const { userId, primaryKey } = getBhashiniCredentials();
  const safeUrl = getSafeInferenceUrl();
  let inferenceHost = 'dhruva-api.bhashini.gov.in';
  try {
    inferenceHost = new URL(safeUrl).hostname;
  } catch {
    // ignore
  }
  return {
    configured: Boolean(primaryKey),
    hasUserId: Boolean(userId),
    hasApiKey: Boolean(primaryKey),
    authMode: primaryKey ? 'direct_or_handshake' : 'unconfigured',
    inferenceHost,
    supportedLanguageCount: BHASHINI_LANGUAGES.length,
  };
}

export function isSupportedBhashiniLanguage(code: string): boolean {
  return code === 'en' || BHASHINI_LANGUAGES.some((l) => l.code === code);
}

function getTtsServiceIdForLanguage(langCode: string): string {
  const dravidian = new Set(['ta', 'te', 'kn', 'ml']);
  const misc = new Set(['brx', 'mni', 'en']);
  if (dravidian.has(langCode)) return 'ai4bharat/indic-tts-coqui-dravidian-gpu--t4';
  if (misc.has(langCode)) return 'ai4bharat/indic-tts-coqui-misc-gpu--t4';
  return 'ai4bharat/indic-tts-coqui-indo_aryan-gpu--t4';
}

export type BhashiniPipelineTaskType =
  | 'translation'
  | 'tts'
  | 'asr'
  | 'transliteration'
  | 'ocr'
  | 'txt-lang-detection'
  | 'audio-lang-detection';

/**
 * Supports SIH / BHASHINI Udyat credentials (userID + secretId/ulcaApiKey)
 * by resolving the active Dhruva inference callback URL, auth header, and serviceId.
 */
export async function resolveDynamicPipelineConfig(params: {
  taskType: BhashiniPipelineTaskType;
  sourceLang: string;
  targetLang?: string;
}): Promise<CachedPipelineConfig | null> {
  const { userId, primaryKey, pipelineId } = getBhashiniCredentials();
  if (!userId || !primaryKey) return null;

  const cacheKey = `${params.taskType}:${params.sourceLang}:${params.targetLang || ''}`;
  const cached = pipelineCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  try {
    const needsTarget =
      params.taskType === 'translation' || params.taskType === 'transliteration';
    const taskConfig = needsTarget
      ? {
          taskType: params.taskType,
          config: {
            language: {
              sourceLanguage: params.sourceLang,
              targetLanguage: params.targetLang || 'hi',
            },
          },
        }
      : {
          taskType: params.taskType,
          config: {
            language: {
              sourceLanguage: params.sourceLang,
            },
          },
        };

    const resp = await fetch(PIPELINE_CONFIG_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        userID: userId,
        ulcaApiKey: primaryKey,
      },
      body: JSON.stringify({
        pipelineTasks: [taskConfig],
        pipelineRequestConfig: { pipelineId },
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!resp.ok) return null;

    const data = (await resp.json()) as {
      pipelineInferenceAPIEndPoint?: {
        callbackUrl?: string;
        inferenceApiKey?: { name?: string; value?: string };
      };
      pipelineResponseConfig?: Array<{
        config?: Array<{ serviceId?: string }>;
      }>;
    };

    const rawCallback = data.pipelineInferenceAPIEndPoint?.callbackUrl || DEFAULT_INFERENCE_URL;
    const safeCallback = validateBhashiniUrl(rawCallback);
    const authName = data.pipelineInferenceAPIEndPoint?.inferenceApiKey?.name || 'Authorization';
    const authVal = data.pipelineInferenceAPIEndPoint?.inferenceApiKey?.value;
    const serviceId = data.pipelineResponseConfig?.[0]?.config?.[0]?.serviceId;

    if (!safeCallback || !authVal || !serviceId) return null;

    const entry: CachedPipelineConfig = {
      callbackUrl: safeCallback,
      authHeaderName: authName,
      authHeaderValue: authVal,
      serviceId,
      expiresAt: Date.now() + 20 * 60_000,
    };
    pipelineCache.set(cacheKey, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function translateWithBhashiniOrFallback(
  ai: GoogleGenAI,
  params: {
    text: string;
    sourceLang: string;
    targetLang: string;
  }
): Promise<TranslationResult> {
  const startedAt = Date.now();
  const cleanText = params.text.trim().slice(0, 2000);
  const sourceLang = isSupportedBhashiniLanguage(params.sourceLang) ? params.sourceLang : 'en';
  const targetLang = isSupportedBhashiniLanguage(params.targetLang) ? params.targetLang : 'hi';

  if (sourceLang === targetLang) {
    return {
      translatedText: cleanText,
      sourceLang,
      targetLang,
      engine: 'bhashini',
      latencyMs: Date.now() - startedAt,
    };
  }

  const { userId, primaryKey } = getBhashiniCredentials();
  const inferenceUrl = getSafeInferenceUrl();

  if (primaryKey) {
    // Path 1: Direct Dhruva Inference call (new hackathon inference key)
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: '*/*',
        Authorization: primaryKey,
      };
      if (userId) headers.userID = userId;

      const resp = await fetch(inferenceUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pipelineTasks: [
            {
              taskType: 'translation',
              config: {
                language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
                serviceId: 'ai4bharat/indictrans-v2-all-gpu--t4',
              },
            },
          ],
          inputData: { input: [{ source: cleanText }] },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          pipelineResponse?: Array<{ output?: Array<{ target?: string }> }>;
        };
        const translated = data?.pipelineResponse?.[0]?.output?.[0]?.target?.trim();
        if (translated) {
          return {
            translatedText: translated,
            sourceLang,
            targetLang,
            engine: 'bhashini',
            latencyMs: Date.now() - startedAt,
          };
        }
      }
    } catch {
      // Proceed to Path 2 dynamic handshake
    }

    // Path 2: SIH / Udyat dynamic pipeline handshake using userID + secretId
    const resolved = await resolveDynamicPipelineConfig({
      taskType: 'translation',
      sourceLang,
      targetLang,
    });
    if (resolved) {
      try {
        const resp = await fetch(resolved.callbackUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: '*/*',
            [resolved.authHeaderName]: resolved.authHeaderValue,
          },
          body: JSON.stringify({
            pipelineTasks: [
              {
                taskType: 'translation',
                config: {
                  language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
                  serviceId: resolved.serviceId,
                },
              },
            ],
            inputData: { input: [{ source: cleanText }] },
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            pipelineResponse?: Array<{ output?: Array<{ target?: string }> }>;
          };
          const translated = data?.pipelineResponse?.[0]?.output?.[0]?.target?.trim();
          if (translated) {
            return {
              translatedText: translated,
              sourceLang,
              targetLang,
              engine: 'bhashini',
              latencyMs: Date.now() - startedAt,
            };
          }
        }
      } catch {
        // Fall through to fast Gemini fallback
      }
    }
  }

  // Fast Gemini fallback (ThinkingLevel.LOW for low-latency localization)
  const langMeta = BHASHINI_LANGUAGES.find((l) => l.code === targetLang);
  const langLabel = langMeta ? `${langMeta.name} (${langMeta.nativeName})` : targetLang;

  let fallbackText = cleanText;
  const fallbackModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  let lastErr: unknown;
  let succeeded = false;
  for (const model of fallbackModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `Translate the following Indian retail store message into natural, polite ${langLabel} script. Keep all currency amounts (₹), product names, and UPI links intact. Return ONLY the translated text without quotes or commentary.\n\nText:\n${cleanText}`,
        config:
          model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : undefined,
      });
      fallbackText = (response.text || cleanText).trim();
      succeeded = true;
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (!succeeded && lastErr) {
    throw lastErr;
  }

  return {
    translatedText: fallbackText,
    sourceLang,
    targetLang,
    engine: 'gemini_fallback',
    latencyMs: Date.now() - startedAt,
    note: primaryKey
      ? 'BHASHINI endpoint did not return a translation; fulfilled via Gemini fallback.'
      : 'Add BHASHINI_USER_ID and BHASHINI_SECRET_ID (or BHASHINI_API_KEY) in Settings > Secrets to use live BHASHINI compute.',
  };
}

export async function synthesizeTtsWithBhashini(params: {
  text: string;
  langCode: string;
  gender?: 'male' | 'female';
}): Promise<TtsResult> {
  const startedAt = Date.now();
  const cleanText = params.text.trim().slice(0, 800);
  const langCode = isSupportedBhashiniLanguage(params.langCode) ? params.langCode : 'hi';
  const { userId, primaryKey } = getBhashiniCredentials();
  const inferenceUrl = getSafeInferenceUrl();

  if (primaryKey) {
    // Path 1: Direct Dhruva TTS call
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: '*/*',
        Authorization: primaryKey,
      };
      if (userId) headers.userID = userId;

      const resp = await fetch(inferenceUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pipelineTasks: [
            {
              taskType: 'tts',
              config: {
                language: { sourceLanguage: langCode },
                serviceId: getTtsServiceIdForLanguage(langCode),
                gender: params.gender === 'male' ? 'male' : 'female',
                samplingRate: 22050,
              },
            },
          ],
          inputData: { input: [{ source: cleanText }] },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          pipelineResponse?: Array<{ audio?: Array<{ audioContent?: string }> }>;
        };
        const audioBase64 = data?.pipelineResponse?.[0]?.audio?.[0]?.audioContent;
        if (audioBase64) {
          return {
            audioBase64,
            audioMimeType: 'audio/wav',
            engine: 'bhashini',
            latencyMs: Date.now() - startedAt,
          };
        }
      }
    } catch {
      // Proceed to Path 2 dynamic handshake
    }

    // Path 2: SIH / Udyat dynamic pipeline handshake for TTS
    const resolved = await resolveDynamicPipelineConfig({
      taskType: 'tts',
      sourceLang: langCode,
    });
    if (resolved) {
      try {
        const resp = await fetch(resolved.callbackUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: '*/*',
            [resolved.authHeaderName]: resolved.authHeaderValue,
          },
          body: JSON.stringify({
            pipelineTasks: [
              {
                taskType: 'tts',
                config: {
                  language: { sourceLanguage: langCode },
                  serviceId: resolved.serviceId,
                  gender: params.gender === 'male' ? 'male' : 'female',
                  samplingRate: 22050,
                },
              },
            ],
            inputData: { input: [{ source: cleanText }] },
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            pipelineResponse?: Array<{ audio?: Array<{ audioContent?: string }> }>;
          };
          const audioBase64 = data?.pipelineResponse?.[0]?.audio?.[0]?.audioContent;
          if (audioBase64) {
            return {
              audioBase64,
              audioMimeType: 'audio/wav',
              engine: 'bhashini',
              latencyMs: Date.now() - startedAt,
            };
          }
        }
      } catch {
        // Fall back to browser speech synthesis
      }
    }
  }

  return {
    engine: 'browser_speech_fallback',
    latencyMs: Date.now() - startedAt,
    note: primaryKey
      ? 'BHASHINI TTS did not return audio for this language; using browser speech playback.'
      : 'Add BHASHINI_USER_ID and BHASHINI_SECRET_ID in Settings > Secrets for native BHASHINI TTS audio.',
  };
}
