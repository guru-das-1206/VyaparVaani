import type {
  BhashiniLanguage,
  CreditRiskStatus,
  Customer,
  InventoryItem,
  LedgerTransaction,
  StockStatus,
  StoreState,
  SupplierReorder,
  TransactionLineItem,
  VernacularPreset,
} from '../types';

export const BHASHINI_LANGUAGES: BhashiniLanguage[] = [
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', region: 'North & Central India' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', region: 'Tamil Nadu & Puducherry' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', region: 'West Bengal & Tripura' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', region: 'Maharashtra & Goa' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', region: 'Andhra Pradesh & Telangana' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', region: 'Karnataka' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', region: 'Gujarat' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', region: 'Kerala' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', region: 'Punjab' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', region: 'Odisha' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', region: 'Assam' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', region: 'Pan-India' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली', region: 'Bihar & Jharkhand' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी', region: 'Goa & Konkan' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', region: 'Sikkim & Darjeeling' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', region: 'Classical' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي', region: 'Western India' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'کٲشُر', region: 'Jammu & Kashmir' },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी', region: 'Jammu' },
  { code: 'brx', name: 'Bodo', nativeName: 'बरʼ', region: 'Assam' },
  { code: 'mni', name: 'Manipuri', nativeName: 'মৈতৈলোন্', region: 'Manipur' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', region: 'Jharkhand & Odisha' },
];

export const VERNACULAR_PRESETS: VernacularPreset[] = [
  {
    id: 'hinglish',
    label: 'Hinglish',
    nativeLabel: 'हिन्दी + EN',
    region: 'North / West',
    defaultTargetLang: 'hi',
    instructionHint:
      'Respond naturally in crisp, friendly Hinglish (conversational Hindi mixed with everyday Indian retail English like khata, udhaar, packet, stock, limit, UPI). Keep answers brief and counter-ready.',
    samplePrompts: [
      {
        title: 'Mid-sentence correction + credit check',
        subtitle: 'Tests intent revision, inventory deduction, and udhaar limit warning',
        text: 'Ramesh bhai ke khate mein 2 bag Aashirvaad aata aur 2 liter Fortune oil daal do—nahi ruko, oil cancel karo, 2 packet Surf Excel kar do, aur check karo unka udhaar limit cross toh nahi ho raha?',
        hasCorrection: true,
      },
      {
        title: 'Low-stock check + instant supplier reorder',
        subtitle: 'Checks stock threshold and raises distributor PO automatically',
        text: 'Check karo Amul butter aur Fortune oil ka stock kitna bacha hai, jo low hai uska supplier ko 20 unit reorder bhej do.',
      },
      {
        title: 'UPI payment received on khata',
        subtitle: 'Logs repayment and recalculates customer credit risk',
        text: 'Imran bhai ne abhi ₹1200 UPI se jama kar diya hai, unka khata update karo aur naya balance batao.',
      },
      {
        title: 'Vernacular WhatsApp UPI receipt',
        subtitle: 'Triggers BHASHINI 22-language receipt localization directly by voice',
        text: 'Ramesh bhai ka updated khata bill aur UPI payment reminder Hindi mein bana kar ready karo.',
      },
    ],
  },
  {
    id: 'tanglish',
    label: 'Tanglish',
    nativeLabel: 'தமிழ் + EN',
    region: 'South',
    defaultTargetLang: 'ta',
    instructionHint:
      'Respond naturally in polite conversational Tanglish (Tamil mixed with everyday retail English words like bill, stock, balance, udhaar/kadan, packet, reorder). Keep replies concise for a busy shop counter.',
    samplePrompts: [
      {
        title: 'Tanglish credit billing + stock check',
        subtitle: 'Logs multi-item credit sale for Lakshmi Amma',
        text: 'Lakshmi amma account-la 1 bag India Gate basmati rice aur 2 pack Tata Tea Gold add pannunga, avanga balance evlo aagudhu sollunga.',
      },
      {
        title: 'Mid-sentence correction in Tanglish',
        subtitle: 'Swaps item mid-utterance and verifies stock',
        text: 'Lakshmi amma-ku 3 bottle oil podunga—illa illa, oil vendaam, 2 kg toor dal podunga cash bill-la.',
        hasCorrection: true,
      },
    ],
  },
  {
    id: 'benglish',
    label: 'Bengali-English',
    nativeLabel: 'বাংলা + EN',
    region: 'East',
    defaultTargetLang: 'bn',
    instructionHint:
      'Respond naturally in friendly Bengali-English (Bangla mixed with everyday shopkeeper English like khata, stock, payment, packet, reorder). Keep responses concise.',
    samplePrompts: [
      {
        title: 'Bengali-English khata sale & balance',
        subtitle: 'Updates Suman Chatterjee khata and checks credit headroom',
        text: 'Suman da-r khatay 1 pack Tata Tea Gold aar 2 packet Parle-G add koro, aar dekho onar baki koto holo.',
      },
      {
        title: 'Payment entry in Bengali-English',
        subtitle: 'Records cash settlement on customer ledger',
        text: 'Suman da akhon 500 taka cash dilen, khata theke minus kore update kore dao.',
      },
    ],
  },
  {
    id: 'marathinglish',
    label: 'Marathi-English',
    nativeLabel: 'मराठी + EN',
    region: 'West',
    defaultTargetLang: 'mr',
    instructionHint:
      'Respond naturally in crisp Marathi-English (conversational Marathi mixed with shopkeeper English terms like khata, udhaar, bill, stock, UPI). Keep responses concise.',
    samplePrompts: [
      {
        title: 'Marathi-English credit entry + alert',
        subtitle: 'Logs goods for Priya Deshmukh and checks remaining credit limit',
        text: 'Priya tai chya khatyat 2 kg toor dal ani 1 packet Maggi 12-pack tak, aani tyancha balance limit check kar.',
      },
    ],
  },
];

export function evaluateCreditRisk(outstandingBalance: number, creditLimit: number): CreditRiskStatus {
  if (creditLimit <= 0) return 'over_limit';
  const ratio = outstandingBalance / creditLimit;
  if (ratio > 1) return 'over_limit';
  if (ratio >= 0.8) return 'near_limit';
  return 'nominal';
}

export function evaluateStockStatus(stockQty: number, reorderThreshold: number): StockStatus {
  if (stockQty <= Math.max(2, Math.floor(reorderThreshold * 0.4))) return 'critical';
  if (stockQty <= reorderThreshold) return 'low_stock';
  return 'healthy';
}

function normalizeToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findCustomerByQuery(customers: Customer[], query: string): Customer | undefined {
  const norm = normalizeToken(query);
  if (!norm) return undefined;

  // 1. Exact ID or exact name/alias match
  for (const c of customers) {
    if (c.id.toLowerCase() === norm || normalizeToken(c.name) === norm) {
      return c;
    }
    if (c.aliases.some((alias) => normalizeToken(alias) === norm)) {
      return c;
    }
  }

  // 2. Substring / token overlap match (handles "Ramesh bhai", "Lakshmi amma", "Suman da")
  const queryWords = norm.split(' ').filter((w) => w.length >= 2);
  let bestMatch: { customer: Customer; score: number } | undefined;

  for (const c of customers) {
    const candidates = [c.name, ...c.aliases].map(normalizeToken);
    let score = 0;
    for (const cand of candidates) {
      if (norm.includes(cand) || cand.includes(norm)) {
        score = Math.max(score, 10 + cand.length);
      }
      for (const word of queryWords) {
        if (cand.split(' ').includes(word)) {
          score += 5;
        }
      }
    }
    if (score > 0 && (!bestMatch || score > bestMatch.score)) {
      bestMatch = { customer: c, score };
    }
  }

  return bestMatch?.customer;
}

export function findInventoryItemByQuery(
  inventory: InventoryItem[],
  query: string
): InventoryItem | undefined {
  const norm = normalizeToken(query);
  if (!norm) return undefined;

  for (const item of inventory) {
    if (
      item.id.toLowerCase() === norm ||
      item.sku.toLowerCase() === norm ||
      normalizeToken(item.name) === norm
    ) {
      return item;
    }
    if (item.aliases.some((alias) => normalizeToken(alias) === norm)) {
      return item;
    }
  }

  const queryWords = norm.split(' ').filter((w) => w.length >= 2);
  let bestMatch: { item: InventoryItem; score: number } | undefined;

  for (const item of inventory) {
    const candidates = [item.name, item.sku, ...item.aliases].map(normalizeToken);
    let score = 0;
    for (const cand of candidates) {
      if (norm.includes(cand) || cand.includes(norm)) {
        score = Math.max(score, 12 + cand.length);
      }
      for (const word of queryWords) {
        if (cand.split(' ').some((cw) => cw === word || cw.startsWith(word))) {
          score += 4;
        }
      }
    }
    if (score > 0 && (!bestMatch || score > bestMatch.score)) {
      bestMatch = { item, score };
    }
  }

  return bestMatch?.item;
}

export function createInitialStoreState(): StoreState {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

  const customers: Customer[] = [
    {
      id: 'cust-ramesh',
      name: 'Ramesh Sharma',
      aliases: ['ramesh', 'ramesh bhai', 'ramesh ji', 'sharma ji'],
      phone: '+91 98201 44210',
      preferredLanguage: 'hi',
      creditLimit: 5000,
      outstandingBalance: 4450,
      lastActivityIso: minsAgo(42),
      trustScore: 76,
    },
    {
      id: 'cust-lakshmi',
      name: 'Lakshmi Narayanan',
      aliases: ['lakshmi', 'lakshmi amma', 'lakshmi ji', 'narayanan'],
      phone: '+91 94441 88321',
      preferredLanguage: 'ta',
      creditLimit: 4000,
      outstandingBalance: 1650,
      lastActivityIso: minsAgo(95),
      trustScore: 94,
    },
    {
      id: 'cust-suman',
      name: 'Suman Chatterjee',
      aliases: ['suman', 'suman da', 'chatterjee', 'suman babu'],
      phone: '+91 98300 71904',
      preferredLanguage: 'bn',
      creditLimit: 3500,
      outstandingBalance: 2950,
      lastActivityIso: minsAgo(150),
      trustScore: 82,
    },
    {
      id: 'cust-priya',
      name: 'Priya Deshmukh',
      aliases: ['priya', 'priya tai', 'deshmukh', 'priya ji'],
      phone: '+91 98220 55109',
      preferredLanguage: 'mr',
      creditLimit: 6000,
      outstandingBalance: 2100,
      lastActivityIso: minsAgo(210),
      trustScore: 96,
    },
    {
      id: 'cust-imran',
      name: 'Imran Khan',
      aliases: ['imran', 'imran bhai', 'khan sahab'],
      phone: '+91 98450 32018',
      preferredLanguage: 'ur',
      creditLimit: 4500,
      outstandingBalance: 4850,
      lastActivityIso: minsAgo(320),
      trustScore: 61,
    },
    {
      id: 'cust-kavita',
      name: 'Kavita Mohanty',
      aliases: ['kavita', 'kavita didi', 'mohanty'],
      phone: '+91 94370 66211',
      preferredLanguage: 'or',
      creditLimit: 3000,
      outstandingBalance: 820,
      lastActivityIso: minsAgo(480),
      trustScore: 91,
    },
  ];

  const inventory: InventoryItem[] = [
    {
      id: 'inv-atta',
      sku: 'GRN-AT5',
      name: 'Aashirvaad Shudh Chakki Atta (5kg)',
      aliases: ['atta', 'aata', 'aashirvaad', 'ashirwad', 'wheat flour', 'gehu aata', 'maavu'],
      category: 'Grains & Staples',
      unit: 'bag',
      unitPrice: 265,
      stockQty: 18,
      reorderThreshold: 8,
      supplierName: 'Mahalaxmi Agro Distributors',
    },
    {
      id: 'inv-oil',
      sku: 'OIL-FS1',
      name: 'Fortune Sunlite Refined Oil (1L)',
      aliases: ['oil', 'tel', 'fortune', 'sunflower oil', 'cooking oil', 'ennai', 'refind'],
      category: 'Oils & Dairy',
      unit: 'pouch',
      unitPrice: 148,
      stockQty: 5,
      reorderThreshold: 10,
      supplierName: 'Adani Wilmar Depot',
    },
    {
      id: 'inv-surf',
      sku: 'HMC-SE1',
      name: 'Surf Excel Quick Wash (1kg)',
      aliases: ['surf', 'surf excel', 'detergent', 'washing powder', 'sabun', 'surf packet'],
      category: 'Home Care',
      unit: 'pack',
      unitPrice: 135,
      stockQty: 14,
      reorderThreshold: 6,
      supplierName: 'HUL Metro Stockist',
    },
    {
      id: 'inv-tea',
      sku: 'BEV-TT5',
      name: 'Tata Tea Gold (500g)',
      aliases: ['tea', 'chai', 'tata tea', 'cha patti', 'tea gold', 'cha'],
      category: 'Beverages & Snacks',
      unit: 'pack',
      unitPrice: 290,
      stockQty: 11,
      reorderThreshold: 6,
      supplierName: 'Tata Consumer Wholesale',
    },
    {
      id: 'inv-butter',
      sku: 'OIL-AB5',
      name: 'Amul Pasteurised Butter (500g)',
      aliases: ['butter', 'makkhan', 'amul butter', 'amul'],
      category: 'Oils & Dairy',
      unit: 'pack',
      unitPrice: 285,
      stockQty: 3,
      reorderThreshold: 8,
      supplierName: 'Amul Cold Chain Hub',
    },
    {
      id: 'inv-rice',
      sku: 'GRN-IG5',
      name: 'India Gate Basmati Rice (5kg)',
      aliases: ['rice', 'chawal', 'basmati', 'india gate', 'arisi', 'chal'],
      category: 'Grains & Staples',
      unit: 'bag',
      unitPrice: 540,
      stockQty: 12,
      reorderThreshold: 5,
      supplierName: 'Mahalaxmi Agro Distributors',
    },
    {
      id: 'inv-dal',
      sku: 'GRN-TD1',
      name: 'Unpolished Toor Dal (1kg)',
      aliases: ['dal', 'toor dal', 'arhar dal', 'paruppu', 'tuvar dal'],
      category: 'Grains & Staples',
      unit: 'kg',
      unitPrice: 168,
      stockQty: 22,
      reorderThreshold: 8,
      supplierName: 'Pune APMC Pulses',
    },
    {
      id: 'inv-maggi',
      sku: 'BEV-MG12',
      name: 'Maggi Masala Noodles (12-Pack)',
      aliases: ['maggi', 'maggie', 'noodles', 'maggi pack'],
      category: 'Beverages & Snacks',
      unit: 'pack',
      unitPrice: 162,
      stockQty: 9,
      reorderThreshold: 6,
      supplierName: 'Nestle Local Agency',
    },
    {
      id: 'inv-parleg',
      sku: 'BEV-PGF',
      name: 'Parle-G Gold Family Pack',
      aliases: ['parle', 'parle-g', 'parleg', 'biscuit', 'biskut'],
      category: 'Beverages & Snacks',
      unit: 'pack',
      unitPrice: 85,
      stockQty: 26,
      reorderThreshold: 10,
      supplierName: 'Shree Balaji FMCG',
    },
  ];

  const transactions: LedgerTransaction[] = [
    {
      id: 'txn-1042',
      timestampIso: minsAgo(42),
      customerId: 'cust-ramesh',
      customerName: 'Ramesh Sharma',
      type: 'credit_sale',
      items: [
        {
          itemId: 'inv-rice',
          itemName: 'India Gate Basmati Rice (5kg)',
          qty: 1,
          unit: 'bag',
          unitPrice: 540,
          lineTotal: 540,
        },
        {
          itemId: 'inv-dal',
          itemName: 'Unpolished Toor Dal (1kg)',
          qty: 2,
          unit: 'kg',
          unitPrice: 168,
          lineTotal: 336,
        },
      ],
      totalAmount: 876,
      balanceAfter: 4450,
      paymentMode: 'udhaar',
      notes: 'Evening ration pickup on monthly khata',
      source: 'voice_live',
      riskFlagged: 'Near ₹5,000 credit limit (89% utilized)',
    },
    {
      id: 'txn-1041',
      timestampIso: minsAgo(95),
      customerId: 'cust-lakshmi',
      customerName: 'Lakshmi Narayanan',
      type: 'payment_received',
      items: [],
      totalAmount: 1000,
      balanceAfter: 1650,
      paymentMode: 'upi',
      notes: 'UPI settlement via PhonePe',
      source: 'voice_live',
    },
    {
      id: 'txn-1040',
      timestampIso: minsAgo(150),
      customerId: 'cust-suman',
      customerName: 'Suman Chatterjee',
      type: 'credit_sale',
      items: [
        {
          itemId: 'inv-tea',
          itemName: 'Tata Tea Gold (500g)',
          qty: 1,
          unit: 'pack',
          unitPrice: 290,
          lineTotal: 290,
        },
        {
          itemId: 'inv-oil',
          itemName: 'Fortune Sunlite Refined Oil (1L)',
          qty: 2,
          unit: 'pouch',
          unitPrice: 148,
          lineTotal: 296,
        },
      ],
      totalAmount: 586,
      balanceAfter: 2950,
      paymentMode: 'udhaar',
      notes: 'Morning counter order',
      source: 'manual',
    },
  ];

  const reorders: SupplierReorder[] = [
    {
      id: 'po-301',
      timestampIso: minsAgo(110),
      itemId: 'inv-butter',
      itemName: 'Amul Pasteurised Butter (500g)',
      supplierName: 'Amul Cold Chain Hub',
      orderQty: 15,
      unit: 'pack',
      estimatedCost: 3750,
      status: 'pending_confirmation',
      source: 'manual',
    },
  ];

  return {
    storeName: 'Shree Ganesh Kirana & Supermart',
    storeLocation: 'Kothrud Counter · Pune',
    ownerName: 'Mahesh Kulkarni',
    customers,
    inventory,
    transactions,
    reorders,
    actionTrace: [],
    offers: [],
    metrics: {
      totalVoiceTurns: 0,
      totalActionsExecuted: 0,
      interruptionsHandled: 0,
      risksCaught: 0,
      latencySamplesMs: [],
      estimatedSecondsSaved: 0,
      languagesUsed: ['hi', 'en'],
    },
  };
}

export interface SaleRequestItem {
  itemQuery: string;
  qty: number;
}

export interface SaleMutationResult {
  ok: boolean;
  error?: string;
  transaction?: LedgerTransaction;
  customer?: Customer;
  creditRiskStatus?: CreditRiskStatus;
  creditWarning?: string;
  lowStockAlerts: string[];
  unmatchedItems: string[];
}

export function applySaleToStore(
  state: StoreState,
  params: {
    customerQuery: string;
    items: SaleRequestItem[];
    paymentMode: 'udhaar' | 'cash' | 'upi';
    notes?: string;
    source: 'voice_live' | 'voice_command' | 'manual';
  }
): SaleMutationResult {
  const customer = findCustomerByQuery(state.customers, params.customerQuery);
  if (!customer) {
    return {
      ok: false,
      error: `Customer "${params.customerQuery}" was not found in the Khata ledger.`,
      lowStockAlerts: [],
      unmatchedItems: [],
    };
  }

  if (!Array.isArray(params.items) || params.items.length === 0) {
    return {
      ok: false,
      error: 'At least one line item is required to record a sale.',
      lowStockAlerts: [],
      unmatchedItems: [],
    };
  }

  const lineItems: TransactionLineItem[] = [];
  const unmatchedItems: string[] = [];
  const lowStockAlerts: string[] = [];

  for (const reqItem of params.items) {
    const qty = Math.max(1, Math.round(Number(reqItem.qty) || 1));
    const sku = findInventoryItemByQuery(state.inventory, reqItem.itemQuery);
    if (!sku) {
      unmatchedItems.push(reqItem.itemQuery);
      continue;
    }
    if (sku.stockQty < qty) {
      return {
        ok: false,
        error: `Insufficient stock for ${sku.name}: requested ${qty} ${sku.unit}, only ${sku.stockQty} available.`,
        lowStockAlerts,
        unmatchedItems,
      };
    }
    lineItems.push({
      itemId: sku.id,
      itemName: sku.name,
      qty,
      unit: sku.unit,
      unitPrice: sku.unitPrice,
      lineTotal: sku.unitPrice * qty,
    });
  }

  if (lineItems.length === 0) {
    return {
      ok: false,
      error: `Could not match requested items (${unmatchedItems.join(', ')}) in store inventory.`,
      lowStockAlerts: [],
      unmatchedItems,
    };
  }

  // Deduct inventory
  for (const line of lineItems) {
    const sku = state.inventory.find((i) => i.id === line.itemId);
    if (sku) {
      sku.stockQty = Math.max(0, sku.stockQty - line.qty);
      const status = evaluateStockStatus(sku.stockQty, sku.reorderThreshold);
      if (status === 'critical' || status === 'low_stock') {
        lowStockAlerts.push(
          `${sku.name} is down to ${sku.stockQty} ${sku.unit} (reorder threshold: ${sku.reorderThreshold})`
        );
      }
    }
  }

  const totalAmount = lineItems.reduce((sum, l) => sum + l.lineTotal, 0);
  const nowIso = new Date().toISOString();

  if (params.paymentMode === 'udhaar') {
    customer.outstandingBalance += totalAmount;
  }
  customer.lastActivityIso = nowIso;

  const creditRiskStatus = evaluateCreditRisk(customer.outstandingBalance, customer.creditLimit);
  let creditWarning: string | undefined;
  if (creditRiskStatus === 'over_limit') {
    creditWarning = `Credit limit breached: ₹${customer.outstandingBalance.toLocaleString('en-IN')} exceeds ₹${customer.creditLimit.toLocaleString('en-IN')} limit by ₹${(customer.outstandingBalance - customer.creditLimit).toLocaleString('en-IN')}.`;
  } else if (creditRiskStatus === 'near_limit') {
    const pct = Math.round((customer.outstandingBalance / customer.creditLimit) * 100);
    creditWarning = `Approaching credit limit: ₹${customer.outstandingBalance.toLocaleString('en-IN')} of ₹${customer.creditLimit.toLocaleString('en-IN')} (${pct}% utilized).`;
  }

  const txn: LedgerTransaction = {
    id: `txn-${1043 + state.transactions.length}`,
    timestampIso: nowIso,
    customerId: customer.id,
    customerName: customer.name,
    type: params.paymentMode === 'udhaar' ? 'credit_sale' : 'cash_sale',
    items: lineItems,
    totalAmount,
    balanceAfter: customer.outstandingBalance,
    paymentMode: params.paymentMode,
    notes: params.notes?.trim() || `${params.paymentMode.toUpperCase()} counter sale`,
    source: params.source,
    riskFlagged: creditWarning,
  };

  state.transactions.unshift(txn);
  if (creditWarning) {
    state.metrics.risksCaught += 1;
  }
  if (lowStockAlerts.length > 0) {
    state.metrics.risksCaught += lowStockAlerts.length;
  }

  return {
    ok: true,
    transaction: txn,
    customer,
    creditRiskStatus,
    creditWarning,
    lowStockAlerts,
    unmatchedItems,
  };
}

export interface PaymentMutationResult {
  ok: boolean;
  error?: string;
  transaction?: LedgerTransaction;
  customer?: Customer;
  creditRiskStatus?: CreditRiskStatus;
}

export function applyPaymentToStore(
  state: StoreState,
  params: {
    customerQuery: string;
    amount: number;
    paymentMode: 'cash' | 'upi';
    notes?: string;
    source: 'voice_live' | 'voice_command' | 'manual';
  }
): PaymentMutationResult {
  const customer = findCustomerByQuery(state.customers, params.customerQuery);
  if (!customer) {
    return {
      ok: false,
      error: `Customer "${params.customerQuery}" was not found in the Khata ledger.`,
    };
  }

  const amount = Math.round(Number(params.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      error: 'Payment amount must be greater than ₹0.',
    };
  }

  const nowIso = new Date().toISOString();
  customer.outstandingBalance = Math.max(0, customer.outstandingBalance - amount);
  customer.lastActivityIso = nowIso;
  customer.trustScore = Math.min(99, customer.trustScore + 2);

  const txn: LedgerTransaction = {
    id: `txn-${1043 + state.transactions.length}`,
    timestampIso: nowIso,
    customerId: customer.id,
    customerName: customer.name,
    type: 'payment_received',
    items: [],
    totalAmount: amount,
    balanceAfter: customer.outstandingBalance,
    paymentMode: params.paymentMode,
    notes: params.notes?.trim() || `${params.paymentMode.toUpperCase()} khata repayment`,
    source: params.source,
  };

  state.transactions.unshift(txn);

  return {
    ok: true,
    transaction: txn,
    customer,
    creditRiskStatus: evaluateCreditRisk(customer.outstandingBalance, customer.creditLimit),
  };
}

export interface ReorderMutationResult {
  ok: boolean;
  error?: string;
  reorder?: SupplierReorder;
}

export function applyReorderToStore(
  state: StoreState,
  params: {
    itemQuery: string;
    orderQty: number;
    source: 'voice_live' | 'voice_command' | 'manual';
  }
): ReorderMutationResult {
  const item = findInventoryItemByQuery(state.inventory, params.itemQuery);
  if (!item) {
    return {
      ok: false,
      error: `Inventory SKU "${params.itemQuery}" was not found.`,
    };
  }

  const qty = Math.round(Number(params.orderQty));
  if (!Number.isFinite(qty) || qty <= 0) {
    return {
      ok: false,
      error: 'Reorder quantity must be a positive number.',
    };
  }

  const wholesaleUnitCost = Math.round(item.unitPrice * 0.84);
  const reorder: SupplierReorder = {
    id: `po-${302 + state.reorders.length}`,
    timestampIso: new Date().toISOString(),
    itemId: item.id,
    itemName: item.name,
    supplierName: item.supplierName,
    orderQty: qty,
    unit: item.unit,
    estimatedCost: wholesaleUnitCost * qty,
    status: 'dispatched',
    source: params.source,
  };

  state.reorders.unshift(reorder);
  return { ok: true, reorder };
}

export function buildCustomerReceiptTextEn(
  storeName: string,
  customer: Customer,
  txn?: LedgerTransaction
): string {
  if (txn && txn.type === 'payment_received') {
    return `${storeName}: Thank you ${customer.name}! Received ₹${txn.totalAmount} via ${txn.paymentMode.toUpperCase()}. Updated Khata balance: ₹${customer.outstandingBalance}.`;
  }
  if (txn && txn.items.length > 0) {
    const itemSummary = txn.items.map((i) => `${i.qty} ${i.unit} ${i.itemName}`).join(', ');
    return `${storeName} Receipt for ${customer.name}: ${itemSummary}. Total: ₹${txn.totalAmount} (${txn.paymentMode.toUpperCase()}). Current Khata due: ₹${customer.outstandingBalance}. Pay easily via UPI: upi://pay?pa=shreeganeshkirana@okaxis&am=${customer.outstandingBalance}`;
  }
  return `${storeName} Friendly Reminder for ${customer.name}: Your current Khata balance is ₹${customer.outstandingBalance} (Credit limit: ₹${customer.creditLimit}). Settle anytime via UPI: upi://pay?pa=shreeganeshkirana@okaxis&am=${customer.outstandingBalance}`;
}
