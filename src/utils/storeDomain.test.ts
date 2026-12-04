import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPaymentToStore,
  applyReorderToStore,
  applySaleToStore,
  createInitialStoreState,
  evaluateCreditRisk,
  evaluateStockStatus,
  findCustomerByQuery,
  findInventoryItemByQuery,
} from './storeDomain';

test('fuzzy vernacular matching resolves Hinglish & Tanglish customer aliases', () => {
  const state = createInitialStoreState();
  assert.equal(findCustomerByQuery(state.customers, 'Ramesh bhai')?.id, 'cust-ramesh');
  assert.equal(findCustomerByQuery(state.customers, 'Lakshmi amma')?.id, 'cust-lakshmi');
  assert.equal(findCustomerByQuery(state.customers, 'Suman da')?.id, 'cust-suman');
  assert.equal(findCustomerByQuery(state.customers, 'Unknown Person'), undefined);
});

test('fuzzy vernacular matching resolves Hindi/Tamil SKU aliases', () => {
  const state = createInitialStoreState();
  assert.equal(findInventoryItemByQuery(state.inventory, 'aata')?.id, 'inv-atta');
  assert.equal(findInventoryItemByQuery(state.inventory, 'Fortune tel')?.id, 'inv-oil');
  assert.equal(findInventoryItemByQuery(state.inventory, 'Surf Excel')?.id, 'inv-surf');
  assert.equal(findInventoryItemByQuery(state.inventory, 'makkhan')?.id, 'inv-butter');
  assert.equal(findInventoryItemByQuery(state.inventory, 'arisi')?.id, 'inv-rice');
});

test('evaluateCreditRisk categorizes nominal, near_limit, and over_limit accurately', () => {
  assert.equal(evaluateCreditRisk(2000, 5000), 'nominal');
  assert.equal(evaluateCreditRisk(4000, 5000), 'near_limit');
  assert.equal(evaluateCreditRisk(5100, 5000), 'over_limit');
});

test('evaluateStockStatus flags critical, low_stock, and healthy levels', () => {
  assert.equal(evaluateStockStatus(2, 8), 'critical');
  assert.equal(evaluateStockStatus(6, 8), 'low_stock');
  assert.equal(evaluateStockStatus(15, 8), 'healthy');
});

test('applySaleToStore deducts stock, increments udhaar balance, and flags credit breach', () => {
  const state = createInitialStoreState();
  const initialAtta = state.inventory.find((i) => i.id === 'inv-atta')!.stockQty;
  const initialSurf = state.inventory.find((i) => i.id === 'inv-surf')!.stockQty;

  // Ramesh starts at ₹4450 / ₹5000 limit; adding 2 Atta (₹530) + 2 Surf (₹270) = ₹800 -> ₹5250 (over limit!)
  const result = applySaleToStore(state, {
    customerQuery: 'Ramesh bhai',
    items: [
      { itemQuery: 'aata', qty: 2 },
      { itemQuery: 'surf excel', qty: 2 },
    ],
    paymentMode: 'udhaar',
    source: 'voice_live',
  });

  assert.equal(result.ok, true);
  assert.equal(result.transaction?.totalAmount, 800);
  assert.equal(result.customer?.outstandingBalance, 5250);
  assert.equal(result.creditRiskStatus, 'over_limit');
  assert.ok(result.creditWarning?.includes('Credit limit breached'));
  assert.equal(state.inventory.find((i) => i.id === 'inv-atta')!.stockQty, initialAtta - 2);
  assert.equal(state.inventory.find((i) => i.id === 'inv-surf')!.stockQty, initialSurf - 2);
});

test('applyPaymentToStore reduces balance and clears over-limit risk', () => {
  const state = createInitialStoreState();
  const result = applyPaymentToStore(state, {
    customerQuery: 'Imran bhai',
    amount: 1200,
    paymentMode: 'upi',
    source: 'voice_live',
  });

  assert.equal(result.ok, true);
  assert.equal(result.customer?.outstandingBalance, 3650);
  assert.equal(result.creditRiskStatus, 'near_limit');
});

test('applyReorderToStore creates a dispatched supplier PO with wholesale cost estimate', () => {
  const state = createInitialStoreState();
  const res = applyReorderToStore(state, {
    itemQuery: 'Amul butter',
    orderQty: 20,
    source: 'voice_live',
  });

  assert.equal(res.ok, true);
  assert.equal(res.reorder?.orderQty, 20);
  assert.equal(res.reorder?.supplierName, 'Amul Cold Chain Hub');
  assert.ok((res.reorder?.estimatedCost ?? 0) > 0);
});
