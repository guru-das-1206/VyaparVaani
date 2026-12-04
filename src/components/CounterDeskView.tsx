import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Hand,
  Loader2,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { StoreState, TranscriptEntry, VernacularPresetId } from '../types';
import { evaluateCreditRisk, evaluateStockStatus, VERNACULAR_PRESETS } from '../utils/storeDomain';
import type { AmbientNoiseLevel, LiveConnectionState } from '../hooks/useGeminiLiveVoice';

interface CounterDeskViewProps {
  storeState: StoreState;
  presetId: VernacularPresetId;
  onChangePreset: (id: VernacularPresetId) => void;
  connectionState: LiveConnectionState;
  errorMessage: string | null;
  isAgentSpeaking: boolean;
  activeToolName: string | null;
  micLevel: number;
  lastLatencyMs: number | null;
  ambientNoise: AmbientNoiseLevel;
  noiseSuppression: boolean;
  transcript: TranscriptEntry[];
  onConnectVoice: () => void;
  onDisconnectVoice: () => void;
  onInterruptAgent: () => void;
  onToggleNoiseSuppression: (val: boolean) => void;
  onChangeAmbientNoise: (level: AmbientNoiseLevel) => void;
  onSubmitVernacularCommand: (text: string) => Promise<void>;
  isCommandRunning: boolean;
  onOpenReceiptForCustomer: (customerId: string) => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function CounterDeskView({
  storeState,
  presetId,
  onChangePreset,
  connectionState,
  errorMessage,
  isAgentSpeaking,
  activeToolName,
  micLevel,
  lastLatencyMs,
  ambientNoise,
  noiseSuppression,
  transcript,
  onConnectVoice,
  onDisconnectVoice,
  onInterruptAgent,
  onToggleNoiseSuppression,
  onChangeAmbientNoise,
  onSubmitVernacularCommand,
  isCommandRunning,
  onOpenReceiptForCustomer,
}: CounterDeskViewProps) {
  const [commandInput, setCommandInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const activePreset =
    VERNACULAR_PRESETS.find((p) => p.id === presetId) ?? VERNACULAR_PRESETS[0];

  const totalOutstanding = storeState.customers.reduce((sum, c) => sum + c.outstandingBalance, 0);
  const flaggedCustomers = storeState.customers.filter(
    (c) => evaluateCreditRisk(c.outstandingBalance, c.creditLimit) !== 'nominal'
  );
  const lowStockItems = storeState.inventory.filter(
    (i) => evaluateStockStatus(i.stockQty, i.reorderThreshold) !== 'healthy'
  );

  const avgLatencyMs =
    storeState.metrics.latencySamplesMs.length > 0
      ? Math.round(
          storeState.metrics.latencySamplesMs.reduce((a, b) => a + b, 0) /
            storeState.metrics.latencySamplesMs.length
        )
      : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) {
      setFormError('Speak or type a vernacular counter instruction first.');
      return;
    }
    setFormError(null);
    setCommandInput('');
    await onSubmitVernacularCommand(trimmed);
  };

  const handleRunScenario = async (text: string) => {
    setFormError(null);
    await onSubmitVernacularCommand(text);
  };

  const isLiveConnected = connectionState === 'connected';
  const isConnecting = connectionState === 'connecting';

  // Build 16 equalizer bars driven strictly by real mic RMS or speaking state
  const barHeights = Array.from({ length: 16 }, (_, idx) => {
    if (!isLiveConnected) return 14;
    const base = isAgentSpeaking ? 0.55 : Math.max(0.08, micLevel * 3.5);
    const wave = Math.abs(Math.sin((idx + 1) * 0.7)) * 0.6 + 0.4;
    return Math.min(100, Math.max(14, Math.round(base * wave * 100)));
  });

  return (
    <div className="space-y-6">
      {/* Top 4-column operational KPI strip (clean single-elevation surface with vertical hairlines) */}
      <section
        aria-label="Counter summary metrics"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 divide-x-0 sm:divide-x divide-slate-200"
      >
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Total Khata Receivable</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            ₹{totalOutstanding.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {flaggedCustomers.length} account(s) near or over limit
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Low-Stock Alerts</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {lowStockItems.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {storeState.reorders.length} active distributor PO(s)
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Measured Turn Latency</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {lastLatencyMs !== null ? `${lastLatencyMs} ms` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {avgLatencyMs !== null ? `Session avg: ${avgLatencyMs} ms` : 'Awaiting first voice turn'}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Actions & Barge-Ins</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {storeState.metrics.totalActionsExecuted}
            <span className="text-slate-400 font-normal text-base">
              {' '}
              / {storeState.metrics.interruptionsHandled}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Backend actions · mid-sentence interruptions
          </p>
        </div>
      </section>

      {/* Main 12-column operational split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 7 columns: Primary Focal Anchor — Gemini Live Vernacular Voice Counter */}
        <section
          aria-label="Live vernacular voice console"
          className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          {/* Console Toolbar: Language Preset + Ambient Noise Resilience */}
          <div className="p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-slate-900">
                  Live Vernacular Voice Counter
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gemini Live Native Audio · Direct Khata, Credit Risk & Inventory Execution
                </p>
              </div>

              <div className="flex items-center gap-2">
                {isLiveConnected && (
                  <button
                    type="button"
                    onClick={onInterruptAgent}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-700"
                  >
                    <Hand className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Interrupt Agent</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={isLiveConnected ? onDisconnectVoice : onConnectVoice}
                  disabled={isConnecting}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-700 ${
                    isLiveConnected
                      ? 'bg-red-700 text-white hover:bg-red-800'
                      : 'bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60'
                  }`}
                >
                  {isConnecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : isLiveConnected ? (
                    <MicOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Mic className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {isConnecting
                      ? 'Connecting Live Audio...'
                      : isLiveConnected
                        ? 'Stop Live Mic'
                        : 'Start Live Voice'}
                  </span>
                </button>
              </div>
            </div>

            {/* Vernacular Language Segmented Control */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Vernacular speech mode"
                className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
              >
                {VERNACULAR_PRESETS.map((preset) => {
                  const selected = preset.id === presetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChangePreset(preset.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Acoustic Field Resilience Controls */}
              <div className="flex items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500">Shop Noise:</span>
                  <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                    {(
                      [
                        { id: 'off', label: 'Off' },
                        { id: 'shop', label: 'Counter' },
                        { id: 'rush_hour', label: 'Rush Hour' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeAmbientNoise(opt.id)}
                        className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          ambientNoise === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleNoiseSuppression(!noiseSuppression)}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap"
                  aria-pressed={noiseSuppression}
                >
                  {noiseSuppression ? (
                    <Volume2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  )}
                  <span>Noise Gate: {noiseSuppression ? 'On' : 'Off'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Audio Signal Strip */}
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {isLiveConnected && (
                <span
                  className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0"
                  aria-label="Live audio connected"
                />
              )}
              <div className="text-xs text-slate-700">
                {isLiveConnected ? (
                  <span className="font-medium text-slate-900">
                    {activeToolName
                      ? `Executing backend tool: ${activeToolName}...`
                      : isAgentSpeaking
                        ? 'Agent speaking (24kHz PCM) — talk over anytime to interrupt'
                        : `Listening in ${activePreset.label} (${activePreset.nativeLabel})`}
                  </span>
                ) : (
                  <span>
                    Mode: <strong className="font-medium text-slate-900">{activePreset.label}</strong>{' '}
                    · Click <strong className="font-medium text-slate-900">Start Live Voice</strong> for
                    hands-free audio or test a spoken scenario below
                  </span>
                )}
              </div>
            </div>

            <div
              className="flex items-end gap-1 h-5"
              aria-hidden="true"
              data-testid="voice-level-bars"
            >
              {barHeights.map((pct, i) => (
                <span
                  key={i}
                  className={`w-1 rounded-xs transition-all duration-100 ${
                    isLiveConnected
                      ? isAgentSpeaking
                        ? 'bg-blue-700'
                        : 'bg-emerald-600'
                      : 'bg-slate-300'
                  }`}
                  style={{ height: `${pct}%` }}
                />
              ))}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mx-5 mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Live Dual-Stream Conversation Transcript */}
          <div
            className="p-5 min-h-[260px] max-h-[340px] overflow-y-auto space-y-4"
            data-testid="conversation-transcript"
          >
            {transcript.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800">
                  Ready for live counter transactions in {activePreset.label}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Start the microphone for native audio-to-audio turn-taking and barge-in, or run one
                  of the code-switched scenarios below to trigger live ledger and inventory mutations.
                </p>
              </div>
            ) : (
              transcript.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex flex-col ${
                    entry.role === 'user'
                      ? 'items-end'
                      : entry.role === 'system'
                        ? 'items-center'
                        : 'items-start'
                  }`}
                >
                  {entry.role === 'system' ? (
                    <p
                      className={`text-xs px-3 py-1 rounded-md ${
                        entry.interrupted
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'text-slate-500 bg-slate-100'
                      }`}
                    >
                      {entry.text}
                    </p>
                  ) : (
                    <div
                      className={`max-w-[88%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                        entry.role === 'user'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px] opacity-75 mb-1">
                        <span>{entry.role === 'user' ? 'Shopkeeper' : 'VyaparVaani'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatTime(entry.timestampIso)}</span>
                        {entry.latencyMs !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{entry.latencyMs} ms</span>
                          </>
                        )}
                        {entry.interrupted && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">Interrupted</span>
                          </>
                        )}
                      </div>
                      <p>{entry.text}</p>
                      {entry.toolNames && entry.toolNames.length > 0 && (
                        <p className="mt-1.5 text-[11px] font-mono text-blue-700">
                          Executed: {entry.toolNames.join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Code-Switched Scenario Starters + Direct Vernacular Command Input */}
          <div className="p-5 border-t border-slate-200 bg-slate-50/70 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600">
                Quick {activePreset.label} Demo Scenarios (triggers live Gemini tool execution)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activePreset.samplePrompts.map((sample) => (
                  <button
                    key={sample.title}
                    type="button"
                    disabled={isCommandRunning}
                    onClick={() => handleRunScenario(sample.text)}
                    className="text-left p-3 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {sample.title}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500 line-clamp-2">“{sample.text}”</p>
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-1.5">
              <label htmlFor="vernacular-command-input" className="sr-only">
                Type a Hinglish, Tanglish, Bengali-English, or Marathi-English counter command
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="vernacular-command-input"
                  type="text"
                  value={commandInput}
                  onChange={(e) => {
                    setCommandInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={`Speak or type in ${activePreset.label}, e.g. "Ramesh bhai ke khate mein 2 bag aata add karo..."`}
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
                />
                <button
                  type="submit"
                  disabled={isCommandRunning}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-blue-700"
                >
                  {isCommandRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isCommandRunning ? 'Running...' : 'Run Command'}</span>
                </button>
              </div>
              {formError && (
                <p role="alert" className="text-xs text-red-700">
                  {formError}
                </p>
              )}
            </form>
          </div>
        </section>

        {/* Right 5 columns: Live Action Execution Trace + Recent Counter Ledger */}
        <div className="xl:col-span-5 space-y-6">
          {/* Action Execution Trace */}
          <section
            aria-label="Backend action execution trace"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Action Execution Trace</h2>
                <p className="text-xs text-slate-500">
                  Voice Intent → Gemini Tool Call → Live Store Mutation
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                {storeState.actionTrace.length} logged
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[290px] overflow-y-auto" data-testid="action-trace-list">
              {storeState.actionTrace.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No backend actions triggered yet. Speak a request or click a scenario on the left
                  to watch live database tool execution appear here.
                </div>
              ) : (
                storeState.actionTrace.slice(0, 12).map((trace) => (
                  <div key={trace.id} className="px-5 py-3.5 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {trace.outcome === 'warning' ? (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-amber-600 shrink-0"
                            aria-hidden="true"
                          />
                        ) : trace.outcome === 'error' ? (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-red-600 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {trace.summary}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                        {trace.latencyMs} ms
                      </span>
                    </div>
                    <p
                      className={`text-xs ${
                        trace.outcome === 'warning'
                          ? 'text-amber-800'
                          : trace.outcome === 'error'
                            ? 'text-red-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {trace.outcomeDetail}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {trace.toolName} · {trace.source.replace('_', ' ')} ·{' '}
                      {formatTime(trace.timestampIso)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Recent Counter Ledger */}
          <section
            aria-label="Recent counter transactions"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent Counter Transactions</h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {storeState.transactions.length} total
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[290px] overflow-y-auto" data-testid="recent-transactions">
              {storeState.transactions.slice(0, 6).map((txn) => (
                <div key={txn.id} className="px-5 py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {txn.customerName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {txn.type === 'payment_received'
                          ? `Repayment (${txn.paymentMode.toUpperCase()})`
                          : txn.items.map((i) => `${i.qty}× ${i.itemName.split(' (')[0]}`).join(', ')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          txn.type === 'payment_received' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {txn.type === 'payment_received' ? '−' : '+'}₹
                        {txn.totalAmount.toLocaleString('en-IN')}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                        Bal ₹{txn.balanceAfter.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  {txn.riskFlagged && (
                    <p className="text-xs text-amber-800 bg-amber-50 px-2.5 py-1 rounded-md">
                      {txn.riskFlagged}
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {txn.id} · {txn.paymentMode.toUpperCase()} · {formatTime(txn.timestampIso)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenReceiptForCustomer(txn.customerId)}
                      className="text-blue-700 hover:underline font-medium whitespace-nowrap"
                    >
                      Send Vernacular Receipt
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
