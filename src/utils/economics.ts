export interface RoiInputs {
  storeCount: number;
  dailyTransactionsPerStore: number;
  avgTicketInr: number;
  udhaarLeakagePct: number; // % of credit revenue typically lost to unrecorded entries
  voiceCostPerTurnInr: number; // INR cost per voice transaction at scale
  saasFeePerStoreMonthlyInr: number; // Subscription price per store
}

export interface RoiMetrics {
  monthlyTransactionsTotal: number;
  monthlyMinutesSavedPerStore: number;
  monthlyHoursSavedNetwork: number;
  monthlyLeakageRecoveredPerStoreInr: number;
  monthlyVoiceComputeCostPerStoreInr: number;
  monthlyGrossMarginPct: number;
  netMonthlyBenefitPerStoreInr: number;
  annualNetworkValueInr: number;
  paybackDays: number;
}

export const DEFAULT_ROI_INPUTS: RoiInputs = {
  storeCount: 250,
  dailyTransactionsPerStore: 85,
  avgTicketInr: 220,
  udhaarLeakagePct: 1.8,
  voiceCostPerTurnInr: 0.06,
  saasFeePerStoreMonthlyInr: 499,
};

// Manual counter POS + khata entry averages ~38 seconds vs ~9 seconds hands-free voice = 29s saved/txn
export const SECONDS_SAVED_PER_VOICE_TXN = 29;
// Assumed 35% of kirana transactions are credit/khata where leakage happens
const CREDIT_SHARE_OF_GMV = 0.35;
// Assumed 65% of unrecorded credit leakage is recovered by instant hands-free logging
const LEAKAGE_RECOVERY_EFFICIENCY = 0.65;

export function calculateCommercialRoi(raw: RoiInputs): RoiMetrics {
  const storeCount = Math.max(1, Math.min(100_000, Math.round(raw.storeCount || 1)));
  const dailyTxns = Math.max(5, Math.min(2000, Math.round(raw.dailyTransactionsPerStore || 5)));
  const avgTicket = Math.max(20, Math.min(25_000, Number(raw.avgTicketInr) || 20));
  const leakagePct = Math.max(0.1, Math.min(15, Number(raw.udhaarLeakagePct) || 0.1));
  const voiceCost = Math.max(0.02, Math.min(5, Number(raw.voiceCostPerTurnInr) || 0.02));
  const saasFee = Math.max(99, Math.min(10_000, Number(raw.saasFeePerStoreMonthlyInr) || 99));

  const monthlyTxnsPerStore = dailyTxns * 30;
  const monthlyTransactionsTotal = monthlyTxnsPerStore * storeCount;

  const monthlyMinutesSavedPerStore = Math.round(
    (monthlyTxnsPerStore * SECONDS_SAVED_PER_VOICE_TXN) / 60
  );
  const monthlyHoursSavedNetwork = Math.round((monthlyMinutesSavedPerStore * storeCount) / 60);

  const monthlyGmvPerStore = monthlyTxnsPerStore * avgTicket;
  const monthlyCreditGmv = monthlyGmvPerStore * CREDIT_SHARE_OF_GMV;
  const monthlyLeakageRecoveredPerStoreInr = Math.round(
    monthlyCreditGmv * (leakagePct / 100) * LEAKAGE_RECOVERY_EFFICIENCY
  );

  // Average ~1.2 voice turns per logged transaction (including occasional credit check / correction)
  const monthlyVoiceComputeCostPerStoreInr = Math.round(monthlyTxnsPerStore * 1.2 * voiceCost);
  const monthlyGrossMarginPct = Math.max(
    0,
    Math.round(((saasFee - monthlyVoiceComputeCostPerStoreInr) / saasFee) * 1000) / 10
  );

  const netMonthlyBenefitPerStoreInr = Math.max(
    0,
    monthlyLeakageRecoveredPerStoreInr - saasFee
  );

  const annualNetworkValueInr = netMonthlyBenefitPerStoreInr * storeCount * 12;

  const dailyBenefitPerStore = monthlyLeakageRecoveredPerStoreInr / 30;
  const paybackDays =
    dailyBenefitPerStore > 0 ? Math.max(1, Math.ceil(saasFee / dailyBenefitPerStore)) : 30;

  return {
    monthlyTransactionsTotal,
    monthlyMinutesSavedPerStore,
    monthlyHoursSavedNetwork,
    monthlyLeakageRecoveredPerStoreInr,
    monthlyVoiceComputeCostPerStoreInr,
    monthlyGrossMarginPct,
    netMonthlyBenefitPerStoreInr,
    annualNetworkValueInr,
    paybackDays,
  };
}
