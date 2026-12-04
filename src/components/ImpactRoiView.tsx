import { useState } from 'react';
import type { StoreState } from '../types';
import { calculateCommercialRoi, DEFAULT_ROI_INPUTS, RoiInputs } from '../utils/economics';

interface ImpactRoiViewProps {
  storeState: StoreState;
}

function formatInrCompact(amount: number): string {
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(2)} L`;
  }
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function ImpactRoiView({ storeState }: ImpactRoiViewProps) {
  const [inputs, setInputs] = useState<RoiInputs>(DEFAULT_ROI_INPUTS);
  const roi = calculateCommercialRoi(inputs);

  const avgLatencyMs =
    storeState.metrics.latencySamplesMs.length > 0
      ? Math.round(
          storeState.metrics.latencySamplesMs.reduce((a, b) => a + b, 0) /
            storeState.metrics.latencySamplesMs.length
        )
      : null;

  const updateField = <K extends keyof RoiInputs>(key: K, value: number) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Measurable Impact & Commercial Viability
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Real session telemetry paired with scalable MSME kirana unit economics
        </p>
      </div>

      {/* Live Measured Session Impact */}
      <section aria-label="Measured session telemetry" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Live Counter Session Measurements</h2>
          <p className="text-xs text-slate-500">
            Observed directly from your active voice and vernacular counter interactions
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-4">
            <p className="text-xs text-slate-500">Voice Turns</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {storeState.metrics.totalVoiceTurns}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-slate-500">Backend Actions</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {storeState.metrics.totalActionsExecuted}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-slate-500">Barge-Ins Handled</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {storeState.metrics.interruptionsHandled}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-slate-500">Avg Turn Latency</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {avgLatencyMs !== null ? `${avgLatencyMs} ms` : '—'}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-slate-500">Risks Flagged</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {storeState.metrics.risksCaught}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-slate-500">Counter Time Saved</p>
            <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {storeState.metrics.estimatedSecondsSaved}s
            </p>
          </div>
        </div>
      </section>

      {/* Commercial Unit Economics & Scale ROI Calculator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section
          aria-label="Scale unit economics parameters"
          className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Scale Assumptions</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Model unit economics from a single neighborhood shop to a 10,000-store FMCG / fintech network
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="roi-stores" className="font-medium text-slate-700">
                  Deployed Kirana Stores
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {inputs.storeCount.toLocaleString('en-IN')}
                </span>
              </div>
              <input
                id="roi-stores"
                type="range"
                min={10}
                max={5000}
                step={10}
                value={inputs.storeCount}
                onChange={(e) => updateField('storeCount', Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="roi-daily-txns" className="font-medium text-slate-700">
                  Daily Voice Counter Transactions / Store
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {inputs.dailyTransactionsPerStore} / day
                </span>
              </div>
              <input
                id="roi-daily-txns"
                type="range"
                min={20}
                max={250}
                step={5}
                value={inputs.dailyTransactionsPerStore}
                onChange={(e) => updateField('dailyTransactionsPerStore', Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="roi-ticket" className="font-medium text-slate-700">
                  Average Basket Ticket Size (₹)
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  ₹{inputs.avgTicketInr}
                </span>
              </div>
              <input
                id="roi-ticket"
                type="range"
                min={80}
                max={1200}
                step={20}
                value={inputs.avgTicketInr}
                onChange={(e) => updateField('avgTicketInr', Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="roi-leakage" className="font-medium text-slate-700">
                  Baseline Unrecorded Udhaar Leakage (%)
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {inputs.udhaarLeakagePct.toFixed(1)}%
                </span>
              </div>
              <input
                id="roi-leakage"
                type="range"
                min={0.5}
                max={5}
                step={0.1}
                value={inputs.udhaarLeakagePct}
                onChange={(e) => updateField('udhaarLeakagePct', Number(e.target.value))}
                className="w-full accent-blue-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label htmlFor="roi-voice-cost" className="block text-xs font-medium text-slate-600 mb-1">
                  Voice Cost / Turn (₹)
                </label>
                <input
                  id="roi-voice-cost"
                  type="number"
                  min={0.05}
                  max={2}
                  step={0.02}
                  value={inputs.voiceCostPerTurnInr}
                  onChange={(e) => updateField('voiceCostPerTurnInr', Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="roi-saas-fee" className="block text-xs font-medium text-slate-600 mb-1">
                  Monthly SaaS Plan (₹)
                </label>
                <input
                  id="roi-saas-fee"
                  type="number"
                  min={149}
                  max={2999}
                  step={50}
                  value={inputs.saasFeePerStoreMonthlyInr}
                  onChange={(e) => updateField('saasFeePerStoreMonthlyInr', Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Right 7 cols: Unit Economics Output */}
        <section
          aria-label="Projected unit economics output"
          className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Unit Economics & Network ROI Breakdown
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Based on 29s saved per hands-free voice ledger entry vs manual POS typing + 65% credit leakage recovery
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
            <div className="p-5">
              <p className="text-xs text-slate-500">Udhaar Recovered / Store</p>
              <p
                className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums"
                data-testid="roi-recovered-per-store"
              >
                ₹{roi.monthlyLeakageRecoveredPerStoreInr.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-slate-500">/mo</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Merchant payback in {roi.paybackDays} day(s)
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs text-slate-500">Annual Network Value</p>
              <p
                className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums"
                data-testid="roi-annual-network"
              >
                {formatInrCompact(roi.annualNetworkValueInr)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Across {inputs.storeCount.toLocaleString('en-IN')} active store(s)
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs text-slate-500">Voice Compute Cost / Store</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                ₹{roi.monthlyVoiceComputeCostPerStoreInr.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-slate-500">/mo</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Est. gross margin: {roi.monthlyGrossMarginPct}% on ₹{inputs.saasFeePerStoreMonthlyInr} plan
              </p>
            </div>
          </div>

          <div className="p-5">
            <table className="w-full text-sm border-collapse">
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 text-slate-600">Monthly Voice Transactions (Network)</td>
                  <td className="py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                    {roi.monthlyTransactionsTotal.toLocaleString('en-IN')} txns
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 text-slate-600">Counter Time Saved / Store</td>
                  <td className="py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                    {Math.round(roi.monthlyMinutesSavedPerStore / 60)} hrs / month (
                    {Math.round(roi.monthlyMinutesSavedPerStore / 30)} min/day)
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 text-slate-600">Total Staff Hours Reclaimed Across Network</td>
                  <td className="py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                    {roi.monthlyHoursSavedNetwork.toLocaleString('en-IN')} hrs / month
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 text-slate-600">Net Monthly Benefit / Merchant (after SaaS fee)</td>
                  <td className="py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                    +₹{roi.netMonthlyBenefitPerStoreInr.toLocaleString('en-IN')} / month
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 text-slate-600">Vernacular Language Reach (Gemini Live + BHASHINI)</td>
                  <td className="py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                    22 Scheduled Indian Languages
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
