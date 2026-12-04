import { FormEvent, useState } from 'react';
import { Languages, Plus, Search } from 'lucide-react';
import type { CreditRiskStatus, StoreState } from '../types';
import { BHASHINI_LANGUAGES, evaluateCreditRisk } from '../utils/storeDomain';

interface KhataCreditViewProps {
  storeState: StoreState;
  onRecordManualEntry: (payload: {
    entryType: 'sale' | 'payment';
    customerQuery: string;
    amount?: number;
    items?: { itemQuery: string; qty: number }[];
    paymentMode: 'udhaar' | 'cash' | 'upi';
    notes?: string;
  }) => Promise<void>;
  onOpenReceiptForCustomer: (customerId: string) => void;
}

export function KhataCreditView({
  storeState,
  onRecordManualEntry,
  onOpenReceiptForCustomer,
}: KhataCreditViewProps) {
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | CreditRiskStatus>('all');
  const [showEntryForm, setShowEntryForm] = useState(false);

  const [entryType, setEntryType] = useState<'payment' | 'sale'>('payment');
  const [customerId, setCustomerId] = useState(storeState.customers[0]?.id ?? '');
  const [paymentMode, setPaymentMode] = useState<'upi' | 'cash' | 'udhaar'>('upi');
  const [amountInput, setAmountInput] = useState('500');
  const [itemId, setItemId] = useState(storeState.inventory[0]?.id ?? '');
  const [itemQty, setItemQty] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredCustomers = storeState.customers.filter((c) => {
    const risk = evaluateCreditRisk(c.outstandingBalance, c.creditLimit);
    if (riskFilter !== 'all' && risk !== riskFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!customerId) {
      setFormError('Select a customer account.');
      return;
    }

    setSubmitting(true);
    try {
      if (entryType === 'payment') {
        const amt = Number(amountInput);
        if (!Number.isFinite(amt) || amt <= 0) {
          setFormError('Enter a valid payment amount greater than ₹0.');
          setSubmitting(false);
          return;
        }
        await onRecordManualEntry({
          entryType: 'payment',
          customerQuery: customerId,
          amount: amt,
          paymentMode: paymentMode === 'cash' ? 'cash' : 'upi',
        });
      } else {
        const qty = Number(itemQty);
        if (!itemId || !Number.isFinite(qty) || qty <= 0) {
          setFormError('Select an item and enter a valid quantity.');
          setSubmitting(false);
          return;
        }
        await onRecordManualEntry({
          entryType: 'sale',
          customerQuery: customerId,
          items: [{ itemQuery: itemId, qty }],
          paymentMode,
        });
      }
      setShowEntryForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save ledger entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const getLangName = (code: string) =>
    BHASHINI_LANGUAGES.find((l) => l.code === code)?.name ?? code.toUpperCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Khata & Credit Risk Ledger</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time customer credit limits synced with voice counter billing and BHASHINI UPI reminders
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowEntryForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{showEntryForm ? 'Close Entry Form' : 'Record Khata Entry'}</span>
        </button>
      </div>

      {/* Inline Entry Drawer */}
      {showEntryForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Log Manual Counter Entry</h2>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
              <button
                type="button"
                onClick={() => {
                  setEntryType('payment');
                  setPaymentMode('upi');
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  entryType === 'payment' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Payment Received
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryType('sale');
                  setPaymentMode('udhaar');
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  entryType === 'sale' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Counter Sale
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="khata-customer-select" className="block text-xs font-medium text-slate-600 mb-1">
                Customer Account
              </label>
              <select
                id="khata-customer-select"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              >
                {storeState.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Bal ₹{c.outstandingBalance})
                  </option>
                ))}
              </select>
            </div>

            {entryType === 'payment' ? (
              <div>
                <label htmlFor="khata-amount-input" className="block text-xs font-medium text-slate-600 mb-1">
                  Amount Received (₹)
                </label>
                <input
                  id="khata-amount-input"
                  type="number"
                  min={1}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900"
                />
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="khata-item-select" className="block text-xs font-medium text-slate-600 mb-1">
                    Product SKU
                  </label>
                  <select
                    id="khata-item-select"
                    value={itemId}
                    onChange={(e) => setItemId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    {storeState.inventory.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} — ₹{i.unitPrice} ({i.stockQty} left)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="khata-qty-input" className="block text-xs font-medium text-slate-600 mb-1">
                    Quantity
                  </label>
                  <input
                    id="khata-qty-input"
                    type="number"
                    min={1}
                    max={50}
                    value={itemQty}
                    onChange={(e) => setItemQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="khata-mode-select" className="block text-xs font-medium text-slate-600 mb-1">
                Payment Mode
              </label>
              <select
                id="khata-mode-select"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as 'upi' | 'cash' | 'udhaar')}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              >
                {entryType === 'sale' && <option value="udhaar">Udhaar (Khata Credit)</option>}
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
              </select>
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-red-700">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEntryForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save to Ledger'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="khata-search-input" className="sr-only">
            Search customers by name, alias, or phone
          </label>
          <input
            id="khata-search-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer (e.g. Ramesh, Lakshmi, Suman)"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Filter by credit risk">
          {(
            [
              { id: 'all', label: 'All Accounts' },
              { id: 'over_limit', label: 'Over Limit' },
              { id: 'near_limit', label: 'Near Limit' },
              { id: 'nominal', label: 'Nominal' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRiskFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                riskFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* High-Density Khata Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Preferred Language</th>
                <th className="py-3 px-4 text-right">Outstanding Udhaar</th>
                <th className="py-3 px-4 text-right">Credit Limit</th>
                <th className="py-3 px-4">Credit Utilization</th>
                <th className="py-3 px-4">Risk Status</th>
                <th className="py-3 px-4 text-right">Outreach</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No customer accounts match your current filter.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => {
                  const risk = evaluateCreditRisk(c.outstandingBalance, c.creditLimit);
                  const pct = Math.min(130, Math.round((c.outstandingBalance / c.creditLimit) * 100));
                  const barWidth = Math.min(100, pct);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500 font-mono">{c.phone}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {getLangName(c.preferredLanguage)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        ₹{c.outstandingBalance.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-600 tabular-nums">
                        ₹{c.creditLimit.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-4 min-w-[140px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                risk === 'over_limit'
                                  ? 'bg-red-600'
                                  : risk === 'near_limit'
                                    ? 'bg-amber-600'
                                    : 'bg-emerald-600'
                              }`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <span className="text-xs font-mono text-slate-600 tabular-nums w-9 text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            risk === 'over_limit'
                              ? 'text-red-700'
                              : risk === 'near_limit'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }
                        >
                          {risk === 'over_limit'
                            ? 'Over Limit'
                            : risk === 'near_limit'
                              ? 'Near Limit'
                              : 'Nominal'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReceiptForCustomer(c.id)}
                          aria-label={`Send vernacular UPI reminder to ${c.name}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                        >
                          <Languages className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>UPI Reminder</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
