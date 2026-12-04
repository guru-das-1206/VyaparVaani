import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoreState, TranscriptEntry, VernacularPresetId } from '../types';
import {
  base64ToInt16,
  computeRmsLevel,
  float32ToInt16Pcm,
  int16PcmToFloat32,
  int16ToBase64,
} from '../utils/audioPcm';

export type LiveConnectionState = 'idle' | 'connecting' | 'connected' | 'error';
export type AmbientNoiseLevel = 'off' | 'shop' | 'rush_hour';

interface UseGeminiLiveVoiceOptions {
  presetId: VernacularPresetId;
  onStateUpdate: (state: StoreState) => void;
}

export function useGeminiLiveVoice({ presetId, onStateUpdate }: UseGeminiLiveVoiceOptions) {
  const [connectionState, setConnectionState] = useState<LiveConnectionState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isAgentSpeaking, setIsAgentSpeaking] = useState(false);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [ambientNoise, setAmbientNoise] = useState<AmbientNoiseLevel>('off');
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);

  // Ambient bazaar/shop floor noise generator refs
  const noiseCtxRef = useRef<AudioContext | null>(null);
  const noiseGainRef = useRef<GainNode | null>(null);
  const noiseSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const onStateUpdateRef = useRef(onStateUpdate);
  onStateUpdateRef.current = onStateUpdate;

  const currentUserLineIdRef = useRef<string | null>(null);
  const currentAgentLineIdRef = useRef<string | null>(null);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped sources
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsAgentSpeaking(false);
  }, []);

  const schedulePcm24kChunk = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const int16 = base64ToInt16(base64Pcm);
    if (int16.length === 0) return;
    const float32 = int16PcmToFloat32(int16);

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now) {
      nextStartTimeRef.current = now + 0.02;
    }

    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration;

    activeSourcesRef.current.add(source);
    setIsAgentSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsAgentSpeaking(false);
      }
    };
  }, []);

  const stopAmbientNoise = useCallback(() => {
    try {
      noiseSourceRef.current?.stop();
      noiseSourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    noiseSourceRef.current = null;
    noiseGainRef.current = null;
    if (noiseCtxRef.current) {
      void noiseCtxRef.current.close();
      noiseCtxRef.current = null;
    }
  }, []);

  const updateAmbientNoise = useCallback(
    (level: AmbientNoiseLevel) => {
      setAmbientNoise(level);
      if (level === 'off') {
        stopAmbientNoise();
        return;
      }

      const targetGain = level === 'shop' ? 0.045 : 0.11;

      if (!noiseCtxRef.current) {
        const ctx = new AudioContext();
        // Synthesize realistic brown/pink street & shop crowd floor noise
        const length = ctx.sampleRate * 4;
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.04 * white) / 1.04;
          data[i] = lastOut * 2.8 + white * 0.08;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 650;
        filter.Q.value = 0.7;

        const gain = ctx.createGain();
        gain.gain.value = targetGain;

        source.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        source.start();

        noiseCtxRef.current = ctx;
        noiseSourceRef.current = source;
        noiseGainRef.current = gain;
      } else if (noiseGainRef.current) {
        noiseGainRef.current.gain.setTargetAtTime(
          targetGain,
          noiseCtxRef.current.currentTime,
          0.08
        );
      }
    },
    [stopAmbientNoise]
  );

  const disconnect = useCallback(() => {
    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    currentUserLineIdRef.current = null;
    currentAgentLineIdRef.current = null;
    setActiveToolName(null);
    setMicLevel(0);
    setConnectionState('idle');
  }, [stopPlaybackQueue]);

  const appendOrUpdateStreamLine = useCallback(
    (role: 'user' | 'agent', chunkText: string, refId: React.MutableRefObject<string | null>) => {
      const cleaned = chunkText;
      if (!cleaned) return;
      setTranscript((prev) => {
        if (refId.current) {
          const idx = prev.findIndex((entry) => entry.id === refId.current);
          if (idx !== -1) {
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              text: `${copy[idx].text}${cleaned}`,
            };
            return copy;
          }
        }
        const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        refId.current = id;
        return [
          ...prev,
          {
            id,
            role,
            text: cleaned.trimStart(),
            timestampIso: new Date().toISOString(),
          },
        ];
      });
    },
    []
  );

  const connect = useCallback(async () => {
    if (connectionState === 'connecting' || connectionState === 'connected') return;
    setErrorMessage(null);
    setConnectionState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/live?preset=${presetId}`);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const floatData = event.inputBuffer.getChannelData(0);
          const rms = computeRmsLevel(floatData);
          setMicLevel(rms);
          const pcm16 = float32ToInt16Pcm(floatData);
          const base64 = int16ToBase64(pcm16);
          ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            latencyMs?: number;
            toolName?: string;
            state?: StoreState;
          };

          if (msg.type === 'live_ready') {
            setConnectionState('connected');
            setTranscript((prev) => [
              ...prev,
              {
                id: `sys-${Date.now()}`,
                role: 'system',
                text: 'Gemini Live native audio session active (16kHz in · 24kHz out). Speak naturally or interrupt mid-sentence.',
                timestampIso: new Date().toISOString(),
              },
            ]);
            if (msg.state) onStateUpdateRef.current(msg.state);
          } else if (msg.type === 'input_transcript' && msg.text) {
            currentAgentLineIdRef.current = null;
            appendOrUpdateStreamLine('user', msg.text, currentUserLineIdRef);
          } else if (msg.type === 'output_transcript' && msg.text) {
            currentUserLineIdRef.current = null;
            appendOrUpdateStreamLine('agent', msg.text, currentAgentLineIdRef);
          } else if (msg.type === 'audio' && msg.data) {
            if (typeof msg.latencyMs === 'number') {
              setLastLatencyMs(msg.latencyMs);
            }
            schedulePcm24kChunk(msg.data);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
            const interruptedAgentId = currentAgentLineIdRef.current;
            currentAgentLineIdRef.current = null;
            currentUserLineIdRef.current = null;
            setTranscript((prev) => {
              const updated = prev.map((entry) =>
                entry.id === interruptedAgentId ? { ...entry, interrupted: true } : entry
              );
              return [
                ...updated,
                {
                  id: `int-${Date.now()}`,
                  role: 'system',
                  text: 'Barge-in detected — agent audio flushed immediately to follow your updated instruction.',
                  timestampIso: new Date().toISOString(),
                  interrupted: true,
                },
              ];
            });
            if (msg.state) onStateUpdateRef.current(msg.state);
          } else if (msg.type === 'tool_started' && msg.toolName) {
            setActiveToolName(msg.toolName);
          } else if (msg.type === 'tool_completed') {
            setActiveToolName(null);
            if (msg.state) onStateUpdateRef.current(msg.state);
          } else if (msg.type === 'turn_complete') {
            currentUserLineIdRef.current = null;
            currentAgentLineIdRef.current = null;
            if (msg.state) onStateUpdateRef.current(msg.state);
          } else if (msg.type === 'state_update' && msg.state) {
            onStateUpdateRef.current(msg.state);
          } else if (msg.type === 'error') {
            setErrorMessage(msg.message || 'Voice session encountered an error.');
            setConnectionState('error');
          } else if (msg.type === 'live_closed') {
            disconnect();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        setErrorMessage('WebSocket connection to Gemini Live server failed.');
        setConnectionState('error');
      };

      ws.onclose = () => {
        setConnectionState((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. You can still run vernacular commands below.';
      setErrorMessage(message);
      setConnectionState('error');
      disconnect();
    }
  }, [
    appendOrUpdateStreamLine,
    connectionState,
    disconnect,
    noiseSuppression,
    presetId,
    schedulePcm24kChunk,
    stopPlaybackQueue,
  ]);

  const interruptAgent = useCallback(() => {
    stopPlaybackQueue();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'manual_interrupt' }));
    } else {
      void fetch('/api/metrics/interruption', { method: 'POST' });
    }
  }, [stopPlaybackQueue]);

  const sendLiveTextTurn = useCallback((text: string): boolean => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      currentUserLineIdRef.current = null;
      currentAgentLineIdRef.current = null;
      setTranscript((prev) => [
        ...prev,
        {
          id: `usr-${Date.now()}`,
          role: 'user',
          text,
          timestampIso: new Date().toISOString(),
        },
      ]);
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return true;
    }
    return false;
  }, []);

  const appendManualTurn = useCallback(
    (userText: string, agentText: string, latencyMs: number, toolNames: string[]) => {
      setLastLatencyMs(latencyMs);
      setTranscript((prev) => [
        ...prev,
        {
          id: `usr-${Date.now()}`,
          role: 'user',
          text: userText,
          timestampIso: new Date().toISOString(),
        },
        {
          id: `agt-${Date.now() + 1}`,
          role: 'agent',
          text: agentText,
          timestampIso: new Date().toISOString(),
          latencyMs,
          toolNames,
        },
      ]);
    },
    []
  );

  const clearTranscript = useCallback(() => {
    setTranscript([]);
  }, []);

  useEffect(() => {
    return () => {
      disconnect();
      stopAmbientNoise();
    };
  }, [disconnect, stopAmbientNoise]);

  return {
    connectionState,
    errorMessage,
    isAgentSpeaking,
    activeToolName,
    micLevel,
    lastLatencyMs,
    ambientNoise,
    noiseSuppression,
    transcript,
    setNoiseSuppression,
    updateAmbientNoise,
    connect,
    disconnect,
    interruptAgent,
    sendLiveTextTurn,
    appendManualTurn,
    clearTranscript,
  };
}
