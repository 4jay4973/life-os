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
        const b = makeBuilder(table);
        // Support await supabase.from("transactions").select(...).eq(...).limit(1)
        const origLimit = b.limit;
        b.limit = () =>
          Object.assign(Promise.resolve({ data: state.transactions, error: null }), {
            ...b,
            limit: origLimit,
          });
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

test("credit card bill payment does not double-count into transactions and final EMI completes", async () => {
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
    actualAmount: 5000,
    paidDate: "2026-12-10",
  });
  assert.equal(state.transactions.length, 0);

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
