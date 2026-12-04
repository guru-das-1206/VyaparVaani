import { useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  FileScan,
  Languages,
  Mic,
  Package,
  RotateCcw,
  X,
} from 'lucide-react';
import type { StoreState } from '../types';
import { evaluateCreditRisk, evaluateStockStatus } from '../utils/storeDomain';

export type WorkspaceTab = 'counter' | 'khata' | 'inventory' | 'lab' | 'bhashini' | 'impact';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  storeState: StoreState;
  bhashiniConfigured: boolean;
  onResetDemo: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const AVATAR_SRC = '/src/assets/images/avatar_shopkeeper_1796168793397.jpg';

export function Sidebar({
  activeTab,
  onSelectTab,
  storeState,
  bhashiniConfigured,
  onResetDemo,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [imgError, setImgError] = useState(false);

  const flaggedCreditCount = storeState.customers.filter(
    (c) => evaluateCreditRisk(c.outstandingBalance, c.creditLimit) !== 'nominal'
  ).length;

  const lowStockCount = storeState.inventory.filter(
    (i) => evaluateStockStatus(i.stockQty, i.reorderThreshold) !== 'healthy'
  ).length;

  const navItems: {
    id: WorkspaceTab;
    label: string;
    icon: typeof Mic;
    meta?: string;
  }[] = [
    { id: 'counter', label: 'Counter Desk', icon: Mic },
    {
      id: 'khata',
      label: 'Khata & Credit',
      icon: BookOpenCheck,
      meta: flaggedCreditCount > 0 ? `${flaggedCreditCount} alert` : undefined,
    },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: Package,
      meta: lowStockCount > 0 ? `${lowStockCount} low` : undefined,
    },
    { id: 'lab', label: 'Bill & Voice Lab', icon: FileScan, meta: '15 AI' },
    { id: 'bhashini', label: 'Bhashini Outreach', icon: Languages },
    { id: 'impact', label: 'Impact & ROI', icon: BarChart3 },
  ];

  const handleNav = (id: WorkspaceTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-200 shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          VyaparVaani
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Main workspace navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-700 ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.meta && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ${
                    isActive ? 'text-slate-300' : 'text-amber-700'
                  }`}
                >
                  {item.meta}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="flex items-center gap-3">
          {!imgError ? (
            <img
              src={AVATAR_SRC}
              alt={`${storeState.ownerName}, store owner`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 shrink-0">
              MK
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{storeState.ownerName}</p>
            <p className="text-xs text-slate-500 truncate">{storeState.storeName}</p>
          </div>
        </div>

        <div className="text-xs text-slate-500 space-y-0.5">
          <p className="truncate">{storeState.storeLocation}</p>
          <p className="truncate">
            Outreach: {bhashiniConfigured ? 'BHASHINI Dhruva' : 'Gemini 22-Lang Ready'}
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDemo}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Reset Store Data</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-62 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-68 max-w-[82vw] h-full">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}
