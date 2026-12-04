import { useState } from 'react';
import { Minus, Plus, Search, Truck } from 'lucide-react';
import type { StockStatus, StoreState } from '../types';
import { evaluateStockStatus } from '../utils/storeDomain';

interface InventoryViewProps {
  storeState: StoreState;
  onAdjustStock: (itemId: string, delta: number) => Promise<void>;
  onPlaceReorder: (itemQuery: string, orderQty: number) => Promise<void>;
}

export function InventoryView({
  storeState,
  onAdjustStock,
  onPlaceReorder,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [reorderingItemId, setReorderingItemId] = useState<string | null>(null);
  const [reorderQty, setReorderQty] = useState('20');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredItems = storeState.inventory.filter((item) => {
    const status = evaluateStockStatus(item.stockQty, item.reorderThreshold);
    if (statusFilter !== 'all' && status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.name.toLowerCase().includes(q) ||
      item.sku.toLowerCase().includes(q) ||
      item.supplierName.toLowerCase().includes(q) ||
      item.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const handleAdjust = async (itemId: string, delta: number) => {
    setBusyId(itemId);
    setErrorMsg(null);
    try {
      await onAdjustStock(itemId, delta);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Stock adjustment failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReorder = async (itemName: string, itemId: string) => {
    const qty = Number(reorderQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setErrorMsg('Enter a valid reorder quantity greater than 0.');
      return;
    }
    setBusyId(itemId);
    setErrorMsg(null);
    try {
      await onPlaceReorder(itemName, qty);
      setReorderingItemId(null);
      setReorderQty('20');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reorder dispatch failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Inventory & Distributor Reorders</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Stock counts deduct automatically on every voice sale and support regional aliases (aata, tel, arisi, makkhan)
        </p>
      </div>

      {errorMsg && (
        <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-lg">
          {errorMsg}
        </p>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="inventory-search-input" className="sr-only">
            Search inventory by product name, SKU, or Hindi/Tamil alias
          </label>
          <input
            id="inventory-search-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU or alias (e.g. aata, tel, butter, dal)"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Filter by stock status">
          {(
            [
              { id: 'all', label: 'All SKUs' },
              { id: 'critical', label: 'Critical' },
              { id: 'low_stock', label: 'Low Stock' },
              { id: 'healthy', label: 'Healthy' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Product & Vernacular Aliases</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4 text-right">Unit Price</th>
                <th className="py-3 px-4 text-right">In Stock</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    No inventory SKUs match your search or stock filter.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const status = evaluateStockStatus(item.stockQty, item.reorderThreshold);
                  const isReordering = reorderingItemId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono">{item.sku}</span> · {item.aliases.slice(0, 4).join(', ')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">{item.supplierName}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-900 tabular-nums">
                        ₹{item.unitPrice}
                        <span className="text-slate-400">/{item.unit}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {item.stockQty}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          / min {item.reorderThreshold}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            status === 'critical'
                              ? 'text-red-700'
                              : status === 'low_stock'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }
                        >
                          {status === 'critical'
                            ? 'Critical'
                            : status === 'low_stock'
                              ? 'Low Stock'
                              : 'Healthy'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isReordering ? (
                          <div className="inline-flex items-center gap-1.5">
                            <label htmlFor={`reorder-qty-${item.id}`} className="sr-only">
                              Reorder quantity for {item.name}
                            </label>
                            <input
                              id={`reorder-qty-${item.id}`}
                              type="number"
                              min={1}
                              max={200}
                              value={reorderQty}
                              onChange={(e) => setReorderQty(e.target.value)}
                              className="w-16 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                            />
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => handleConfirmReorder(item.name, item.id)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                            >
                              Dispatch PO
                            </button>
                            <button
                              type="button"
                              onClick={() => setReorderingItemId(null)}
                              className="px-2 py-1 text-xs text-slate-500 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === item.id || item.stockQty <= 0}
                              onClick={() => handleAdjust(item.id, -1)}
                              aria-label={`Decrease stock for ${item.name}`}
                              className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => handleAdjust(item.id, 1)}
                              aria-label={`Increase stock for ${item.name}`}
                              className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReorderingItemId(item.id);
                                setReorderQty('20');
                              }}
                              aria-label={`Place supplier reorder for ${item.name}`}
                              className="inline-flex items-center gap-1 ml-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-blue-200 rounded-md whitespace-nowrap"
                            >
                              <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Reorder</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Supplier Purchase Orders */}
      <section aria-label="Active distributor purchase orders" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Dispatched Distributor Reorders</h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {storeState.reorders.length} order(s)
          </span>
        </div>

        <div className="divide-y divide-slate-100" data-testid="reorders-list">
          {storeState.reorders.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              No supplier reorders placed yet. Use the Reorder button above or ask VyaparVaani by voice.
            </p>
          ) : (
            storeState.reorders.map((po) => (
              <div key={po.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {po.itemName}{' '}
                    <span className="font-mono text-xs text-slate-500">
                      × {po.orderQty} {po.unit}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {po.id} · {po.supplierName} · via {po.source.replace('_', ' ')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    Est. ₹{po.estimatedCost.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-emerald-700 font-medium">
                    {po.status === 'dispatched' ? 'Dispatched to Supplier' : 'Pending Confirmation'}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
