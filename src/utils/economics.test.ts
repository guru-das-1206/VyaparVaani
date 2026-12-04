import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCommercialRoi, DEFAULT_ROI_INPUTS } from './economics';

test('calculateCommercialRoi computes positive unit economics for default kirana scale', () => {
  const res = calculateCommercialRoi(DEFAULT_ROI_INPUTS);
  assert.equal(res.monthlyTransactionsTotal, 250 * 85 * 30);
  assert.ok(res.monthlyMinutesSavedPerStore > 1000);
  assert.ok(res.monthlyLeakageRecoveredPerStoreInr > DEFAULT_ROI_INPUTS.saasFeePerStoreMonthlyInr);
  assert.ok(res.paybackDays >= 1 && res.paybackDays <= 10);
});

test('calculateCommercialRoi scales linearly with store count', () => {
  const single = calculateCommercialRoi({ ...DEFAULT_ROI_INPUTS, storeCount: 1 });
  const hundred = calculateCommercialRoi({ ...DEFAULT_ROI_INPUTS, storeCount: 100 });
  assert.equal(hundred.monthlyTransactionsTotal, single.monthlyTransactionsTotal * 100);
  assert.equal(hundred.annualNetworkValueInr, single.annualNetworkValueInr * 100);
});

test('calculateCommercialRoi clamps invalid inputs safely', () => {
  const res = calculateCommercialRoi({
    storeCount: -5,
    dailyTransactionsPerStore: 0,
    avgTicketInr: -100,
    udhaarLeakagePct: 0,
    voiceCostPerTurnInr: 0,
    saasFeePerStoreMonthlyInr: 0,
  });
  assert.ok(res.monthlyTransactionsTotal > 0);
  assert.ok(res.paybackDays >= 1);
});
