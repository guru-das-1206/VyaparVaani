import { FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ActionTraceEntry, OfferBroadcast, StoreState, VernacularPresetId } from '../src/types.ts';
import {
  applyPaymentToStore,
  applyReorderToStore,
  applySaleToStore,
  BHASHINI_LANGUAGES,
  buildCustomerReceiptTextEn,
  evaluateCreditRisk,
  evaluateStockStatus,
  findCustomerByQuery,
  findInventoryItemByQuery,
  VERNACULAR_PRESETS,
} from '../src/utils/storeDomain.ts';
import { SECONDS_SAVED_PER_VOICE_TXN } from '../src/utils/economics.ts';
import { isSupportedBhashiniLanguage, translateWithBhashiniOrFallback } from './bhashini.ts';

export function createGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractCleanErrorMessage(err: unknown, fallback = 'Request failed.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // not raw JSON
  }
  return raw;
}

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const modelsToTry =
    params.model === 'gemini-4-hydrogen'
      ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
      : params.model === 'gemini-3.1-flash-lite'
        ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
        : [params.model];

  let lastError: unknown;
  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const config =
          model === 'gemini-3.1-flash-lite' && params.config && 'thinkingConfig' in params.config
            ? (() => {
                const { thinkingConfig: _drop, ...rest } = params.config as Record<string, unknown>;
                return rest;
              })()
            : params.config;
        return await ai.models.generateContent({ ...params, model, config });
      } catch (err) {
        lastError = err;
        const msg = extractCleanErrorMessage(err);
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('429');
        if (!isTransient) throw err;
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export const STORE_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'lookup_customer_credit',
    description:
      'Look up a kirana customer khata (credit) account, current outstanding udhaar balance, credit limit, risk status, preferred Indian language, and recent transactions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: {
          type: Type.STRING,
          description: 'Customer name or vernacular alias (e.g., "Ramesh bhai", "Lakshmi amma", "Suman da").',
        },
      },
      required: ['customerName'],
    },
  },
  {
    name: 'record_sale_and_ledger',
    description:
      'Record a counter sale (udhaar credit, cash, or UPI) for a customer, automatically deducting inventory quantities, updating the customer khata balance, and checking credit limits and low-stock thresholds. If the speaker corrected or cancelled an item mid-sentence, ONLY include the final intended items.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: {
          type: Type.STRING,
          description: 'Customer name or alias.',
        },
        items: {
          type: Type.ARRAY,
          description: 'Final list of items the customer is taking (exclude any cancelled items).',
          items: {
            type: Type.OBJECT,
            properties: {
              itemName: {
                type: Type.STRING,
                description: 'Product name or Hindi/Tamil/regional alias (e.g. "aata", "Surf Excel", "toor dal").',
              },
              quantity: {
                type: Type.NUMBER,
                description: 'Positive integer quantity of packs/bags/kg.',
              },
            },
            required: ['itemName', 'quantity'],
          },
        },
        paymentMode: {
          type: Type.STRING,
          description: 'Must be one of "udhaar", "cash", or "upi". Defaults to "udhaar" if put on khata.',
        },
        notes: {
          type: Type.STRING,
          description: 'Optional short note about the transaction.',
        },
      },
      required: ['customerName', 'items', 'paymentMode'],
    },
  },
  {
    name: 'record_khata_payment',
    description:
      'Record a cash or UPI payment received from a customer toward their khata udhaar balance.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: {
          type: Type.STRING,
          description: 'Customer name or alias.',
        },
        amountInr: {
          type: Type.NUMBER,
          description: 'Amount received in Indian Rupees (INR).',
        },
        paymentMode: {
          type: Type.STRING,
          description: 'Must be "cash" or "upi".',
        },
      },
      required: ['customerName', 'amountInr', 'paymentMode'],
    },
  },
  {
    name: 'check_inventory',
    description:
      'Check stock quantity, price, and reorder status for a specific product, or pass query "low" to list all low-stock and critical items.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        itemQuery: {
          type: Type.STRING,
          description: 'Product name/alias (e.g., "Amul butter", "Fortune oil") or "low" for all low-stock items.',
        },
      },
      required: ['itemQuery'],
    },
  },
  {
    name: 'create_supplier_reorder',
    description:
      'Create and dispatch a wholesale supplier restock purchase order for a store SKU.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        itemName: {
          type: Type.STRING,
          description: 'Product name or alias to reorder.',
        },
        quantity: {
          type: Type.NUMBER,
          description: 'Number of units to order from the distributor.',
        },
      },
      required: ['itemName', 'quantity'],
    },
  },
  {
    name: 'generate_vernacular_receipt',
    description:
      'Generate and localize a digital WhatsApp receipt or UPI payment reminder for a customer in their preferred regional Indian language using BHASHINI.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: {
          type: Type.STRING,
          description: 'Customer name or alias.',
        },
        targetLanguageCode: {
          type: Type.STRING,
          description:
            'Optional ISO language code (hi, ta, bn, mr, te, kn, gu, or, ml, pa, ur). Defaults to the customer preferred language.',
        },
      },
      required: ['customerName'],
    },
  },
  {
    name: 'create_daily_offer_broadcast',
    description:
      'Curate a shopkeeper spoken daily offer or fresh-arrival announcement into shareable multi-language neighborhood WhatsApp promo cards via BHASHINI.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        spokenOfferText: {
          type: Type.STRING,
          description: 'The raw daily offer, fresh arrival, or discount announced by the shopkeeper.',
        },
        targetLanguageCodes: {
          type: Type.ARRAY,
          description: 'List of 1-3 ISO Indian language codes (e.g. ["hi", "ta", "mr"]).',
          items: { type: Type.STRING },
        },
      },
      required: ['spokenOfferText'],
    },
  },
];

export function buildCounterSystemInstruction(
  state: StoreState,
  presetId: VernacularPresetId
): string {
  const preset = VERNACULAR_PRESETS.find((p) => p.id === presetId) ?? VERNACULAR_PRESETS[0];
  const customerList = state.customers
    .map(
      (c) =>
        `${c.name} (aliases: ${c.aliases.slice(0, 3).join(', ')}; lang: ${c.preferredLanguage}; limit: ₹${c.creditLimit}; bal: ₹${c.outstandingBalance})`
    )
    .join('\n- ');
  const skuList = state.inventory
    .map(
      (i) =>
        `${i.name} (aliases: ${i.aliases.slice(0, 4).join(', ')}; ₹${i.unitPrice}/${i.unit}; stock: ${i.stockQty}, reorder <= ${i.reorderThreshold})`
    )
    .join('\n- ');

  return [
    `You are VyaparVaani, a fast, dependable, action-oriented vernacular voice counter co-pilot for "${state.storeName}" (${state.storeLocation}), owned by ${state.ownerName}.`,
    `Language style: ${preset.instructionHint}`,
    `CRITICAL OPERATIONAL RULES:`,
    `1. You are NOT a passive Q&A bot. Whenever the shopkeeper mentions a sale, khata entry, payment, credit check, stock check, supplier reorder, or WhatsApp receipt, IMMEDIATELY call the appropriate backend tool(s) before confirming.`,
    `2. MID-SENTENCE CORRECTIONS & INTERRUPTIONS: Indian shopkeepers frequently correct themselves mid-sentence ("oil cancel karo, Surf Excel kar do"). Carefully honor ONLY the final intended items and immediately adapt if interrupted.`,
    `3. PROACTIVE RISK REASONING: When a tool returns a credit limit breach, near-limit warning, or low-stock alert, explicitly call it out clearly in your spoken reply (with exact ₹ rupees and units) and suggest the next practical action (like UPI reminder or supplier reorder).`,
    `4. KEEP IT COUNTER-FAST: Keep responses concise (2–3 natural sentences max), warm, and practical for a noisy Indian kirana counter.`,
    `\nActive Khata Customers:\n- ${customerList}`,
    `\nStore Inventory Catalog:\n- ${skuList}`,
  ].join('\n');
}

export interface ToolExecutionResult {
  toolResponse: Record<string, unknown>;
  trace: ActionTraceEntry;
}

export async function executeStoreTool(
  ai: GoogleGenAI,
  state: StoreState,
  toolName: string,
  rawArgs: Record<string, unknown>,
  source: 'gemini_live' | 'gemini_agent'
): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  const txSource = source === 'gemini_live' ? 'voice_live' : 'voice_command';

  let toolResponse: Record<string, unknown> = {};
  let outcome: 'success' | 'warning' | 'error' = 'success';
  let summary = toolName;
  let outcomeDetail = 'Executed';

  try {
    if (toolName === 'lookup_customer_credit') {
      const query = String(rawArgs.customerName || '');
      const customer = findCustomerByQuery(state.customers, query);
      if (!customer) {
        outcome = 'error';
        summary = `Credit lookup failed for "${query}"`;
        outcomeDetail = 'Customer not found in Khata ledger';
        toolResponse = { ok: false, error: outcomeDetail };
      } else {
        const risk = evaluateCreditRisk(customer.outstandingBalance, customer.creditLimit);
        const utilizationPct = Math.round((customer.outstandingBalance / customer.creditLimit) * 100);
        const recent = state.transactions
          .filter((t) => t.customerId === customer.id)
          .slice(0, 3)
          .map((t) => ({
            id: t.id,
            type: t.type,
            totalAmount: t.totalAmount,
            paymentMode: t.paymentMode,
          }));
        outcome = risk === 'nominal' ? 'success' : 'warning';
        summary = `Checked Khata credit for ${customer.name}`;
        outcomeDetail = `₹${customer.outstandingBalance.toLocaleString('en-IN')} / ₹${customer.creditLimit.toLocaleString('en-IN')} (${utilizationPct}% · ${risk.replace('_', ' ')})`;
        toolResponse = {
          ok: true,
          customer: {
            name: customer.name,
            outstandingBalance: customer.outstandingBalance,
            creditLimit: customer.creditLimit,
            remainingHeadroom: Math.max(0, customer.creditLimit - customer.outstandingBalance),
            utilizationPct,
            riskStatus: risk,
            preferredLanguage: customer.preferredLanguage,
            trustScore: customer.trustScore,
          },
          recentTransactions: recent,
        };
      }
    } else if (toolName === 'record_sale_and_ledger') {
      const customerQuery = String(rawArgs.customerName || '');
      const paymentModeRaw = String(rawArgs.paymentMode || 'udhaar').toLowerCase();
      const paymentMode: 'udhaar' | 'cash' | 'upi' =
        paymentModeRaw === 'cash' || paymentModeRaw === 'upi' ? paymentModeRaw : 'udhaar';
      const rawItems = Array.isArray(rawArgs.items) ? rawArgs.items : [];
      const items = rawItems.map((entry: Record<string, unknown>) => ({
        itemQuery: String(entry?.itemName || ''),
        qty: Number(entry?.quantity) || 1,
      }));

      const res = applySaleToStore(state, {
        customerQuery,
        items,
        paymentMode,
        notes: typeof rawArgs.notes === 'string' ? rawArgs.notes : undefined,
        source: txSource,
      });

      if (!res.ok) {
        outcome = 'error';
        summary = `Sale entry failed for "${customerQuery}"`;
        outcomeDetail = res.error || 'Could not record sale';
        toolResponse = { ok: false, error: res.error };
      } else {
        outcome = res.creditWarning || res.lowStockAlerts.length > 0 ? 'warning' : 'success';
        summary = `Recorded ₹${res.transaction!.totalAmount.toLocaleString('en-IN')} ${paymentMode.toUpperCase()} sale for ${res.customer!.name}`;
        outcomeDetail = res.creditWarning
          ? res.creditWarning
          : `New Khata balance: ₹${res.customer!.outstandingBalance.toLocaleString('en-IN')} · ${res.transaction!.items.length} SKU(s) deducted`;
        toolResponse = {
          ok: true,
          transactionId: res.transaction!.id,
          totalAmountInr: res.transaction!.totalAmount,
          itemsBilled: res.transaction!.items.map((l) => `${l.qty} ${l.unit} ${l.itemName} (₹${l.lineTotal})`),
          updatedKhataBalanceInr: res.customer!.outstandingBalance,
          creditLimitInr: res.customer!.creditLimit,
          creditRiskStatus: res.creditRiskStatus,
          creditWarning: res.creditWarning ?? null,
          lowStockAlerts: res.lowStockAlerts,
        };
      }
    } else if (toolName === 'record_khata_payment') {
      const customerQuery = String(rawArgs.customerName || '');
      const amount = Number(rawArgs.amountInr) || 0;
      const modeRaw = String(rawArgs.paymentMode || 'upi').toLowerCase();
      const paymentMode: 'cash' | 'upi' = modeRaw === 'cash' ? 'cash' : 'upi';

      const res = applyPaymentToStore(state, {
        customerQuery,
        amount,
        paymentMode,
        source: txSource,
      });

      if (!res.ok) {
        outcome = 'error';
        summary = `Payment entry failed for "${customerQuery}"`;
        outcomeDetail = res.error || 'Could not record payment';
        toolResponse = { ok: false, error: res.error };
      } else {
        outcome = 'success';
        summary = `Recorded ₹${res.transaction!.totalAmount.toLocaleString('en-IN')} ${paymentMode.toUpperCase()} payment from ${res.customer!.name}`;
        outcomeDetail = `Updated Khata balance: ₹${res.customer!.outstandingBalance.toLocaleString('en-IN')} (${res.creditRiskStatus?.replace('_', ' ')})`;
        toolResponse = {
          ok: true,
          transactionId: res.transaction!.id,
          amountReceivedInr: res.transaction!.totalAmount,
          updatedKhataBalanceInr: res.customer!.outstandingBalance,
          creditLimitInr: res.customer!.creditLimit,
          creditRiskStatus: res.creditRiskStatus,
        };
      }
    } else if (toolName === 'check_inventory') {
      const query = String(rawArgs.itemQuery || 'low').trim();
      if (query.toLowerCase() === 'low' || query.toLowerCase() === 'all') {
        const lowItems = state.inventory.filter(
          (i) => evaluateStockStatus(i.stockQty, i.reorderThreshold) !== 'healthy'
        );
        outcome = lowItems.length > 0 ? 'warning' : 'success';
        summary = `Checked store low-stock inventory`;
        outcomeDetail =
          lowItems.length > 0
            ? `${lowItems.length} item(s) need restocking: ${lowItems.map((i) => `${i.name} (${i.stockQty})`).join(', ')}`
            : 'All inventory items are above reorder thresholds';
        toolResponse = {
          ok: true,
          lowStockItems: lowItems.map((i) => ({
            name: i.name,
            stockQty: i.stockQty,
            unit: i.unit,
            reorderThreshold: i.reorderThreshold,
            status: evaluateStockStatus(i.stockQty, i.reorderThreshold),
            supplierName: i.supplierName,
          })),
        };
      } else {
        const item = findInventoryItemByQuery(state.inventory, query);
        if (!item) {
          outcome = 'error';
          summary = `Inventory lookup failed for "${query}"`;
          outcomeDetail = 'SKU not found';
          toolResponse = { ok: false, error: `Item "${query}" not found in inventory.` };
        } else {
          const status = evaluateStockStatus(item.stockQty, item.reorderThreshold);
          outcome = status === 'healthy' ? 'success' : 'warning';
          summary = `Checked stock for ${item.name}`;
          outcomeDetail = `${item.stockQty} ${item.unit} available (threshold ${item.reorderThreshold} · ${status.replace('_', ' ')})`;
          toolResponse = {
            ok: true,
            item: {
              name: item.name,
              stockQty: item.stockQty,
              unit: item.unit,
              unitPriceInr: item.unitPrice,
              reorderThreshold: item.reorderThreshold,
              status,
              supplierName: item.supplierName,
            },
          };
        }
      }
    } else if (toolName === 'create_supplier_reorder') {
      const itemQuery = String(rawArgs.itemName || '');
      const qty = Number(rawArgs.quantity) || 10;
      const res = applyReorderToStore(state, {
        itemQuery,
        orderQty: qty,
        source: txSource,
      });

      if (!res.ok) {
        outcome = 'error';
        summary = `Supplier reorder failed for "${itemQuery}"`;
        outcomeDetail = res.error || 'Could not place reorder';
        toolResponse = { ok: false, error: res.error };
      } else {
        outcome = 'success';
        summary = `Dispatched PO ${res.reorder!.id} for ${res.reorder!.orderQty} ${res.reorder!.unit} ${res.reorder!.itemName}`;
        outcomeDetail = `Supplier: ${res.reorder!.supplierName} · Est. ₹${res.reorder!.estimatedCost.toLocaleString('en-IN')}`;
        toolResponse = {
          ok: true,
          reorderId: res.reorder!.id,
          itemName: res.reorder!.itemName,
          supplierName: res.reorder!.supplierName,
          orderQty: res.reorder!.orderQty,
          estimatedCostInr: res.reorder!.estimatedCost,
          status: res.reorder!.status,
        };
      }
    } else if (toolName === 'generate_vernacular_receipt') {
      const customerQuery = String(rawArgs.customerName || '');
      const customer = findCustomerByQuery(state.customers, customerQuery);
      if (!customer) {
        outcome = 'error';
        summary = `Receipt localization failed for "${customerQuery}"`;
        outcomeDetail = 'Customer not found';
        toolResponse = { ok: false, error: `Customer "${customerQuery}" not found.` };
      } else {
        const targetLang =
          typeof rawArgs.targetLanguageCode === 'string' && rawArgs.targetLanguageCode.trim()
            ? rawArgs.targetLanguageCode.trim().toLowerCase()
            : customer.preferredLanguage;
        const latestTxn = state.transactions.find((t) => t.customerId === customer.id);
        const receiptEn = buildCustomerReceiptTextEn(state.storeName, customer, latestTxn);
        const translation = await translateWithBhashiniOrFallback(ai, {
          text: receiptEn,
          sourceLang: 'en',
          targetLang,
        });
        const langMeta = BHASHINI_LANGUAGES.find((l) => l.code === translation.targetLang);
        outcome = 'success';
        summary = `Localized WhatsApp receipt for ${customer.name} in ${langMeta?.name || translation.targetLang}`;
        outcomeDetail = `Engine: ${translation.engine === 'bhashini' ? 'BHASHINI Dhruva NMT' : 'Gemini Fallback'} · Ready for WhatsApp`;
        if (!state.metrics.languagesUsed.includes(translation.targetLang)) {
          state.metrics.languagesUsed.push(translation.targetLang);
        }
        toolResponse = {
          ok: true,
          customerName: customer.name,
          phone: customer.phone,
          language: langMeta?.name || translation.targetLang,
          engine: translation.engine,
          translatedReceipt: translation.translatedText,
        };
      }
    } else if (toolName === 'create_daily_offer_broadcast') {
      const spokenOfferText = String(rawArgs.spokenOfferText || '').trim().slice(0, 600);
      const rawCodes = Array.isArray(rawArgs.targetLanguageCodes)
        ? rawArgs.targetLanguageCodes.map((c) => String(c).toLowerCase())
        : ['hi', 'ta'];
      const targetLanguages = Array.from(
        new Set(rawCodes.filter((c) => isSupportedBhashiniLanguage(c)))
      ).slice(0, 3);
      if (targetLanguages.length === 0) targetLanguages.push('hi');

      if (!spokenOfferText) {
        outcome = 'error';
        summary = 'Offer broadcast failed';
        outcomeDetail = 'Spoken offer text was empty';
        toolResponse = { ok: false, error: 'Spoken offer text is required.' };
      } else {
        const curatedResp = await generateContentWithRetry(ai, {
          model: 'gemini-4-hydrogen',
          contents: `Turn this spoken Indian kirana offer into a concise English headline (max 8 words) and body (max 30 words) for neighborhood WhatsApp translation:\n"${spokenOfferText}"`,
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
        const bodyEn = (parsed.bodyEn || spokenOfferText).trim();
        const fullOffer = `${headlineEn}\n${bodyEn}\n— ${state.storeName}`;

        const translations = await Promise.all(
          targetLanguages.map(async (langCode) => {
            const tr = await translateWithBhashiniOrFallback(ai, {
              text: fullOffer,
              sourceLang: 'en',
              targetLang: langCode,
            });
            const langMeta = BHASHINI_LANGUAGES.find((l) => l.code === langCode);
            if (!state.metrics.languagesUsed.includes(langCode)) {
              state.metrics.languagesUsed.push(langCode);
            }
            return {
              langCode,
              langName: langMeta ? `${langMeta.name} (${langMeta.nativeName})` : langCode,
              translatedText: tr.translatedText,
              engine: tr.engine,
            };
          })
        );

        const offer: OfferBroadcast = {
          id: `offer-${Date.now()}`,
          timestampIso: new Date().toISOString(),
          rawSpokenInput: spokenOfferText,
          headlineEn,
          bodyEn,
          translations,
        };
        state.offers.unshift(offer);
        if (state.offers.length > 10) state.offers.length = 10;

        outcome = 'success';
        summary = `Curated voice offer broadcast in ${translations.length} language(s)`;
        outcomeDetail = `${headlineEn} (${targetLanguages.map((l) => l.toUpperCase()).join(', ')})`;
        toolResponse = {
          ok: true,
          offerId: offer.id,
          headlineEn,
          languagesLocalized: translations.map((t) => t.langName),
          savedToOutreachStudio: true,
        };
      }
    } else {
      outcome = 'error';
      summary = `Unknown tool "${toolName}"`;
      outcomeDetail = 'Tool not registered';
      toolResponse = { ok: false, error: `Unknown tool: ${toolName}` };
    }
  } catch (err) {
    outcome = 'error';
    summary = `Error running ${toolName}`;
    outcomeDetail = err instanceof Error ? err.message : 'Unexpected tool error';
    toolResponse = { ok: false, error: outcomeDetail };
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const trace: ActionTraceEntry = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestampIso: new Date().toISOString(),
    toolName,
    summary,
    args: rawArgs,
    outcome,
    outcomeDetail,
    latencyMs,
    source,
  };

  state.actionTrace.unshift(trace);
  if (state.actionTrace.length > 40) {
    state.actionTrace.length = 40;
  }
  state.metrics.totalActionsExecuted += 1;
  state.metrics.estimatedSecondsSaved += SECONDS_SAVED_PER_VOICE_TXN;

  return { toolResponse, trace };
}
