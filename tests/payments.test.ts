import test from "node:test";
import assert from "node:assert/strict";
import { recordObligationPayment, type PayableObligation } from "../src/lib/payments";

function createMockSupabase() {
  const state = {
    occurrences: [] as Array<Record<string, unknown>>,
    transactions: [] as Array<Record<string, unknown>>,
    obligationUpdates: [] as Array<Record<string, unknown>>,
  };

  function makeBuilder(table: string) {
    const filters: Record<string, unknown> = {};
    const builder = {
      select() {
        return builder;
      },
      eq(col: string, val: unknown) {
        filters[col] = val;
        return builder;
      },
      gte() {
        return builder;
      },
      lt() {
        return builder;
      },
      limit() {
        return builder;
      },
      async maybeSingle() {
        if (table === "obligation_occurrences") {
          const found = state.occurrences.find(
            (o) => o.obligation_id === filters.obligation_id && o.due_date === filters.due_date
          );
          return { data: found ?? null, error: null };
        }
        return { data: null, error: null };
      },
      insert(row: Record<string, unknown>) {
        if (table === "transactions") {
          const created = { id: `txn-${state.transactions.length + 1}`, ...row };
          state.transactions.push(created);
          return {
            select() {
              return {
                async single() {
                  return { data: created, error: null };
                },
              };
            },
          };
        }
        return Promise.resolve({ data: row, error: null });
      },
      async upsert(row: Record<string, unknown>) {
        if (table === "obligation_occurrences") {
          const idx = state.occurrences.findIndex(
            (o) => o.obligation_id === row.obligation_id && o.due_date === row.due_date
          );
          if (idx >= 0) state.occurrences[idx] = row;
          else state.occurrences.push(row);
        }
        return { data: row, error: null };
      },
      update(patch: Record<string, unknown>) {
        return {
          async eq() {
            state.obligationUpdates.push(patch);
            return { data: patch, error: null };
          },
        };
      },
    };
    return builder;
  }

  const supabase = {
    from(table: string) {
      if (table === "transactions") {
        const filters: Record<string, unknown> = {};
        const b = makeBuilder(table);
        b.eq = (col: string, val: unknown) => {
          filters[col] = val;
          return b;
        };
        const origLimit = b.limit;
        b.limit = () =>
          Object.assign(
            Promise.resolve({
              data: state.transactions.filter(
                (t) => !filters.obligation_id || t.obligation_id === filters.obligation_id
              ),
              error: null,
            }),
            {
              ...b,
              limit: origLimit,
            }
          );
        return b;
      }
      return makeBuilder(table);
    },
  };

  return { supabase: supabase as unknown as Parameters<typeof recordObligationPayment>[0]["supabase"], state };
}

test("recordObligationPayment prevents duplicate transactions for same billing period", async () => {
  const { supabase, state } = createMockSupabase();
  const emi: PayableObligation = {
    id: "obl-1",
    type: "emi",
    name: "Personal loan",
    category: "Loan/EMI",
    amount: 6000,
    cycle: "monthly",
    due_day: 3,
    next_due_date: "2026-12-03",
    total_installments: 60,
    paid_installments: 50,
  };

  const first = await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: emi,
    actualAmount: 6000,
    paidDate: "2026-12-03",
  });
  assert.equal(first.alreadyPaid, false);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].occurred_at, "2026-12-03T12:00:00Z");
  assert.equal(state.obligationUpdates[0].is_paid_current, true);
  assert.equal(state.obligationUpdates[0].paid_installments, 51);
  assert.equal(state.obligationUpdates[0].status, "active");

  // Second call for the same period must NOT create a second transaction
  const second = await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: emi,
    actualAmount: 6000,
    paidDate: "2026-12-03",
  });
  assert.equal(second.alreadyPaid, true);
  assert.equal(state.transactions.length, 1);
});

test("credit card bill payment records card_settlement without double-counting and recurring card bill links credit_card_id", async () => {
  const { supabase, state } = createMockSupabase();
  const card: PayableObligation = {
    id: "card-1",
    type: "credit_card",
    name: "Axis",
    amount: 5000,
    cycle: "monthly",
    due_day: 10,
    next_due_date: "2026-12-10",
  };

  await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: card,
    actualAmount: 2000,
    paidDate: "2026-12-08",
    expectedDueAmount: 5000,
  });
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].entry_type, "card_settlement");
  assert.equal(state.transactions[0].credit_card_id, "card-1");
  assert.equal(state.obligationUpdates[0].is_paid_current, false);

  // Top-up remaining ₹3,000 -> marks card bill fully paid
  await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: card,
    actualAmount: 3000,
    paidDate: "2026-12-10",
    expectedDueAmount: 3000,
  });
  assert.equal(state.transactions.length, 2);
  assert.equal(state.obligationUpdates[1].is_paid_current, true);

  const wifiViaCard: PayableObligation = {
    id: "bill-wifi",
    type: "bill",
    name: "Wi-Fi",
    category: "Bills",
    amount: 1000,
    cycle: "monthly",
    due_day: 5,
    next_due_date: "2026-12-05",
    payment_method: "credit_card",
    credit_card_id: "card-1",
  };
  await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: wifiViaCard,
    actualAmount: 1000,
    paidDate: "2026-12-05",
  });
  assert.equal(state.transactions.length, 3);
  assert.equal(state.transactions[2].entry_type, "expense");
  assert.equal(state.transactions[2].obligation_id, "bill-wifi");
  assert.equal(state.transactions[2].credit_card_id, "card-1");

  const finalEmi: PayableObligation = {
    id: "emi-final",
    type: "emi",
    name: "Phone EMI",
    amount: 4500,
    cycle: "monthly",
    due_day: 10,
    next_due_date: "2026-12-10",
    total_installments: 12,
    paid_installments: 11,
  };
  await recordObligationPayment({
    supabase,
    userId: "user-1",
    item: finalEmi,
    actualAmount: 4500,
    paidDate: "2026-12-10",
  });
  const lastUpdate = state.obligationUpdates[state.obligationUpdates.length - 1];
  assert.equal(lastUpdate.paid_installments, 12);
  assert.equal(lastUpdate.status, "completed");
});
