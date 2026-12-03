import test from "node:test";
import assert from "node:assert/strict";
import { computeCardStats, type CardObligationInput, type CardTxnInput, type LinkedEmiInput } from "../src/lib/card-stats";

const axisCard: CardObligationInput = {
  id: "card-axis",
  amount: 0,
  credit_limit: 180000,
  billing_day: 1,
  status: "active",
  is_paid_current: false,
};

const now = new Date("2026-12-03T12:00:00Z");

test("credit card EMI blocks full remaining principal and updates accurately as installments and bills are paid", () => {
  const speakerEmi0: LinkedEmiInput = {
    id: "emi-speaker",
    name: "speaker from amazone",
    type: "emi",
    amount: 1108,
    status: "active",
    credit_card_id: "card-axis",
    total_installments: 3,
    paid_installments: 0,
  };

  // 1. Initial 0/3 paid -> full ₹3,324 blocked on Axis limit
  const s0 = computeCardStats(axisCard, [], [speakerEmi0], now);
  assert.equal(s0.emiBlocked, 3324);
  assert.equal(s0.currentBillDue, 0);
  assert.equal(s0.totalUsed, 3324);
  assert.equal(s0.remaining, 180000 - 3324);

  // 2. 1st installment billed (1/3 paid, ₹1,108 expense on Axis) -> ₹2,216 remaining EMI + ₹1,108 current bill = ₹3,324 used
  const speakerEmi1: LinkedEmiInput = { ...speakerEmi0, paid_installments: 1 };
  const billedTxn: CardTxnInput = {
    id: "txn-1",
    credit_card_id: "card-axis",
    entry_type: "expense",
    amount: 1108,
    category: "Loan/EMI",
    note: "speaker from amazone (Paid)",
    occurred_at: "2026-12-03T12:00:00Z",
  };
  const s1 = computeCardStats(axisCard, [billedTxn], [speakerEmi1], now);
  assert.equal(s1.emiBlocked, 2216);
  assert.equal(s1.currentBillDue, 1108);
  assert.equal(s1.totalUsed, 3324);

  // 3. Axis card bill settled (₹1,108 card_settlement) -> currentBillDue drops to 0, totalUsed = ₹2,216
  const settlementTxn: CardTxnInput = {
    id: "txn-2",
    credit_card_id: "card-axis",
    entry_type: "card_settlement",
    amount: 1108,
    category: "Bills",
    note: "Axis Bill Payment",
    occurred_at: "2026-12-03T12:00:00Z",
  };
  const s2 = computeCardStats(axisCard, [billedTxn, settlementTxn], [speakerEmi1], now);
  assert.equal(s2.currentBillDue, 0);
  assert.equal(s2.emiBlocked, 2216);
  assert.equal(s2.totalUsed, 2216);
  assert.equal(s2.remaining, 180000 - 2216);

  // 4. All 3 installments completed -> 0 blocked
  const speakerDone: LinkedEmiInput = { ...speakerEmi0, paid_installments: 3, status: "completed" };
  const s3 = computeCardStats(axisCard, [], [speakerDone], now);
  assert.equal(s3.emiBlocked, 0);
  assert.equal(s3.totalUsed, 0);
  assert.equal(s3.remaining, 180000);
});
