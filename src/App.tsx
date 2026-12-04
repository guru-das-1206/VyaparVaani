import { useCallback, useEffect, useState } from 'react';
import { Loader2, Menu, Mic, MicOff } from 'lucide-react';
import type { StoreState, VernacularPresetId } from './types';
import { useGeminiLiveVoice } from './hooks/useGeminiLiveVoice';
import { Sidebar, WorkspaceTab } from './components/Sidebar';
import { CounterDeskView } from './components/CounterDeskView';
import { KhataCreditView } from './components/KhataCreditView';
import { InventoryView } from './components/InventoryView';
import { BhashiniOutreachView } from './components/BhashiniOutreachView';
import { BhashiniSuiteView } from './components/BhashiniSuiteView';
import { ImpactRoiView } from './components/ImpactRoiView';

interface BhashiniStatusInfo {
  configured: boolean;
  hasUserId: boolean;
  hasApiKey: boolean;
  inferenceHost: string;
  supportedLanguageCount: number;
}

const TAB_TITLES: Record<WorkspaceTab, string> = {
  counter: 'Counter Desk',
  khata: 'Khata & Credit',
  inventory: 'Inventory',
  lab: 'Bill & Voice Lab',
  bhashini: 'Bhashini Outreach',
  impact: 'Impact & ROI',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('counter');
  const [presetId, setPresetId] = useState<VernacularPresetId>('hinglish');
  const [storeState, setStoreState] = useState<StoreState | null>(null);
  const [bhashiniStatus, setBhashiniStatus] = useState<BhashiniStatusInfo>({
    configured: false,
    hasUserId: false,
    hasApiKey: false,
    inferenceHost: 'dhruva-api.bhashini.gov.in',
    supportedLanguageCount: 22,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [isCommandRunning, setIsCommandRunning] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [receiptCustomerId, setReceiptCustomerId] = useState<string | null>(null);

  const fetchInitialState = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error('Unable to load store state from server.');
      const data = await res.json();
      setStoreState(data.state);
      if (data.bhashini) setBhashiniStatus(data.bhashini);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to connect to VyaparVaani server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchInitialState();
  }, [fetchInitialState]);

  const handleStateUpdate = useCallback((next: StoreState) => {
    setStoreState(next);
  }, []);

  const voice = useGeminiLiveVoice({
    presetId,
    onStateUpdate: handleStateUpdate,
  });

  const handleChangePreset = (nextPreset: VernacularPresetId) => {
    setPresetId(nextPreset);
    if (voice.connectionState === 'connected') {
      voice.disconnect();
    }
  };

  const handleSubmitVernacularCommand = async (text: string) => {
    // If Gemini Live voice session is open, inject directly into the native audio session
    if (voice.connectionState === 'connected' && voice.sendLiveTextTurn(text)) {
      return;
    }

    // Otherwise run the server-side Gemini agent with the exact same backend tools
    setCommandError(null);
    setIsCommandRunning(true);
    try {
      const res = await fetch('/api/agent/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, presetId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to execute vernacular command.');
      }
      if (data.state) setStoreState(data.state);
      voice.appendManualTurn(
        text,
        data.replyText,
        data.latencyMs ?? 0,
        Array.isArray(data.toolNames) ? data.toolNames : []
      );
    } catch (err) {
      setCommandError(
        err instanceof Error ? err.message : 'Command execution failed. Please try again.'
      );
    } finally {
      setIsCommandRunning(false);
    }
  };

  const handleRecordManualEntry = async (payload: {
    entryType: 'sale' | 'payment';
    customerQuery: string;
    amount?: number;
    items?: { itemQuery: string; qty: number }[];
    paymentMode: 'udhaar' | 'cash' | 'upi';
    notes?: string;
  }) => {
    const res = await fetch('/api/ledger/entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save ledger entry.');
    if (data.state) setStoreState(data.state);
  };

  const handleAdjustStock = async (itemId: string, delta: number) => {
    const res = await fetch('/api/inventory/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, delta }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update inventory.');
    if (data.state) setStoreState(data.state);
  };

  const handlePlaceReorder = async (itemQuery: string, orderQty: number) => {
    const res = await fetch('/api/reorders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemQuery, orderQty }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to place supplier reorder.');
    if (data.state) setStoreState(data.state);
  };

  const handleResetDemo = async () => {
    voice.disconnect();
    voice.clearTranscript();
    const res = await fetch('/api/reset', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setStoreState(data.state);
    }
  };

  const handleOpenReceiptForCustomer = (customerId: string) => {
    setReceiptCustomerId(customerId);
    setActiveTab('bhashini');
  };

  if (loading || !storeState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-sm w-full text-center space-y-3">
          {loadError ? (
            <>
              <p className="text-sm font-semibold text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={() => void fetchInitialState()}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg"
              >
                Retry Connection
              </button>
            </>
          ) : (
            <>
              <Loader2 className="w-6 h-6 animate-spin text-blue-700 mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700">Loading VyaparVaani Counter...</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const isLiveConnected = voice.connectionState === 'connected';
  const isConnecting = voice.connectionState === 'connecting';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        storeState={storeState}
        bhashiniConfigured={bhashiniStatus.configured}
        onResetDemo={() => void handleResetDemo()}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Strict SaaS Top Bar: Contextual Breadcrumb on left + Single Primary Action on right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap hidden sm:inline">VyaparVaani</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {TAB_TITLES[activeTab]}
              </span>
            </nav>
          </div>

          {(activeTab !== 'counter' || isLiveConnected) && (
            <button
              type="button"
              onClick={() => {
                if (activeTab !== 'counter') setActiveTab('counter');
                if (isLiveConnected) {
                  voice.disconnect();
                } else {
                  void voice.connect();
                }
              }}
              disabled={isConnecting}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-700 ${
                isLiveConnected
                  ? 'bg-red-700 text-white hover:bg-red-800'
                  : 'bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60'
              }`}
            >
              {isConnecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : isLiveConnected ? (
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isConnecting
                  ? 'Connecting...'
                  : isLiveConnected
                    ? 'End Voice Session'
                    : 'Go Live Voice'}
              </span>
            </button>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {activeTab === 'counter' && (
            <CounterDeskView
              storeState={storeState}
              presetId={presetId}
              onChangePreset={handleChangePreset}
              connectionState={voice.connectionState}
              errorMessage={commandError || voice.errorMessage}
              isAgentSpeaking={voice.isAgentSpeaking}
              activeToolName={voice.activeToolName}
              micLevel={voice.micLevel}
              lastLatencyMs={voice.lastLatencyMs}
              ambientNoise={voice.ambientNoise}
              noiseSuppression={voice.noiseSuppression}
              transcript={voice.transcript}
              onConnectVoice={() => void voice.connect()}
              onDisconnectVoice={voice.disconnect}
              onInterruptAgent={voice.interruptAgent}
              onToggleNoiseSuppression={voice.setNoiseSuppression}
              onChangeAmbientNoise={voice.updateAmbientNoise}
              onSubmitVernacularCommand={handleSubmitVernacularCommand}
              isCommandRunning={isCommandRunning}
              onOpenReceiptForCustomer={handleOpenReceiptForCustomer}
            />
          )}

          {activeTab === 'khata' && (
            <KhataCreditView
              storeState={storeState}
              onRecordManualEntry={handleRecordManualEntry}
              onOpenReceiptForCustomer={handleOpenReceiptForCustomer}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              storeState={storeState}
              onAdjustStock={handleAdjustStock}
              onPlaceReorder={handlePlaceReorder}
            />
          )}

          {activeTab === 'lab' && (
            <BhashiniSuiteView
              storeState={storeState}
              bhashiniStatus={bhashiniStatus}
              onStateUpdated={handleStateUpdate}
              onImportSale={handleRecordManualEntry}
            />
          )}

          {activeTab === 'bhashini' && (
            <BhashiniOutreachView
              storeState={storeState}
              bhashiniStatus={bhashiniStatus}
              preselectedCustomerId={receiptCustomerId}
              onStateUpdated={handleStateUpdate}
            />
          )}

          {activeTab === 'impact' && <ImpactRoiView storeState={storeState} />}
        </main>
      </div>
    </div>
  );
}
