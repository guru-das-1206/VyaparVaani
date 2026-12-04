export type VernacularPresetId = 'hinglish' | 'tanglish' | 'benglish' | 'marathinglish';

export interface VernacularPreset {
  id: VernacularPresetId;
  label: string;
  nativeLabel: string;
  region: string;
  defaultTargetLang: string;
  instructionHint: string;
  samplePrompts: {
    title: string;
    subtitle: string;
    text: string;
    hasCorrection?: boolean;
  }[];
}

export type CreditRiskStatus = 'nominal' | 'near_limit' | 'over_limit';
export type StockStatus = 'healthy' | 'low_stock' | 'critical';

export interface Customer {
  id: string;
  name: string;
  aliases: string[];
  phone: string;
  preferredLanguage: string; // ISO-639-1 code for BHASHINI (hi, ta, bn, mr, kn, te, or, gu...)
  creditLimit: number;
  outstandingBalance: number;
  lastActivityIso: string;
  trustScore: number; // 0-100 payment regularity based on history
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  aliases: string[];
  category: 'Grains & Staples' | 'Oils & Dairy' | 'Home Care' | 'Beverages & Snacks';
  unit: string;
  unitPrice: number;
  stockQty: number;
  reorderThreshold: number;
  supplierName: string;
}

export interface TransactionLineItem {
  itemId: string;
  itemName: string;
  qty: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
}

export interface LedgerTransaction {
  id: string;
  timestampIso: string;
  customerId: string;
  customerName: string;
  type: 'credit_sale' | 'cash_sale' | 'payment_received';
  items: TransactionLineItem[];
  totalAmount: number;
  balanceAfter: number;
  paymentMode: 'udhaar' | 'cash' | 'upi';
  notes: string;
  source: 'voice_live' | 'voice_command' | 'manual';
  riskFlagged?: string;
}

export interface SupplierReorder {
  id: string;
  timestampIso: string;
  itemId: string;
  itemName: string;
  supplierName: string;
  orderQty: number;
  unit: string;
  estimatedCost: number;
  status: 'dispatched' | 'pending_confirmation';
  source: 'voice_live' | 'voice_command' | 'manual';
}

export interface ActionTraceEntry {
  id: string;
  timestampIso: string;
  toolName: string;
  summary: string;
  args: Record<string, unknown>;
  outcome: 'success' | 'warning' | 'error';
  outcomeDetail: string;
  latencyMs: number;
  source: 'gemini_live' | 'gemini_agent' | 'manual' | 'bhashini';
}

export interface SessionMetrics {
  totalVoiceTurns: number;
  totalActionsExecuted: number;
  interruptionsHandled: number;
  risksCaught: number;
  latencySamplesMs: number[];
  estimatedSecondsSaved: number;
  languagesUsed: string[];
}

export interface OfferBroadcast {
  id: string;
  timestampIso: string;
  rawSpokenInput: string;
  headlineEn: string;
  bodyEn: string;
  translations: {
    langCode: string;
    langName: string;
    translatedText: string;
    engine: 'bhashini' | 'gemini_fallback';
    audioBase64?: string;
    audioMimeType?: string;
  }[];
}

export interface StoreState {
  storeName: string;
  storeLocation: string;
  ownerName: string;
  customers: Customer[];
  inventory: InventoryItem[];
  transactions: LedgerTransaction[];
  reorders: SupplierReorder[];
  actionTrace: ActionTraceEntry[];
  offers: OfferBroadcast[];
  metrics: SessionMetrics;
}

export interface BhashiniLanguage {
  code: string;
  name: string;
  nativeName: string;
  region: string;
}

export interface TranscriptEntry {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  timestampIso: string;
  interrupted?: boolean;
  latencyMs?: number;
  toolNames?: string[];
}
