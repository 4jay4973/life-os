import type { SupabaseClient } from "@supabase/supabase-js";
import { advanceDueDate, shouldRolloverToNextCycle, type RecurrenceCycle } from "./recurrence";

export type PayableObligation = {
  id: string;
  type: "credit_card" | "bill" | "subscription" | "emi" | "upi_mandate" | "other";
  name: string;
  category?: string;
  amount: number;
  cycle: RecurrenceCycle;
  due_day: number;
  end_date?: string | null;
  next_due_date: string;
  payment_method?: string;
  credit_card_id?: string | null;
  status?: "active" | "paused" | "completed" | "cancelled";
  total_installments?: number | null;
  paid_installments?: number;
  is_paid_current?: boolean;
};

/**
 * Idempotently records a payment for the current billing cycle of an obligation.
 * Guarantees at most ONE transaction per (obligation_id, due_date) / billing month.
 */
export async function recordObligationPayment(params: {
  supabase: SupabaseClient;
  userId: string;
  item: PayableObligation;
  actualAmount: number;
  paidDate: string;
}): Promise<{ alreadyPaid: boolean }> {
  const { supabase, userId, item, actualAmount, paidDate } = params;

  // 1. Idempotency check on obligation_occurrences for this exact due_date
  const { data: existingOcc } = await supabase
    .from("obligation_occurrences")
    .select("id, status, transaction_id")
    .eq("obligation_id", item.id)
    .eq("due_date", item.next_due_date)
    .maybeSingle();

  if (existingOcc?.status === "paid") {
    return { alreadyPaid: true };
  }

  // 2. Guard against duplicate transaction in the same month for non-weekly schedules
  let txnId: string | null = existingOcc?.transaction_id ?? null;
  if (!txnId && actualAmount > 0) {
    let duplicateInMonth = false;
    if (item.cycle !== "weekly") {
      const monthPrefix = paidDate.slice(0, 7);
      const monthStart = `${monthPrefix}-01T00:00:00Z`;
      const [y, m] = monthPrefix.split("-").map(Number);
      const nextMonth = m === 12 ? `${y + 1}-01-01T00:00:00Z` : `${y}-${String(m + 1).padStart(2, "0")}-01T00:00:00Z`;

      const { data: existingTxns } = await supabase
        .from("transactions")
        .select("id")
        .eq("user_id", userId)
        .eq("obligation_id", item.id)
        .gte("occurred_at", monthStart)
        .lt("occurred_at", nextMonth)
        .limit(1);

      if (existingTxns && existingTxns.length > 0) {
        txnId = existingTxns[0].id;
        duplicateInMonth = true;
      }
    }

    if (!duplicateInMonth) {
      const isCardBillPayment = item.type === "credit_card";
      const linkedCardId = isCardBillPayment
        ? item.id
        : item.payment_method === "credit_card"
          ? (item.credit_card_id ?? null)
          : null;

      const { data: txn } = await supabase
        .from("transactions")
        .insert({
          user_id: userId,
          obligation_id: item.id,
          credit_card_id: linkedCardId,
          entry_type: isCardBillPayment ? "card_settlement" : "expense",
          amount: actualAmount,
          category: isCardBillPayment
            ? "Bills"
            : item.type === "subscription"
              ? "Entertainment"
              : item.category || "Bills",
          note: isCardBillPayment ? `${item.name} Bill Payment` : `${item.name} (Paid)`,
          source: "web",
          occurred_at: `${paidDate}T12:00:00Z`,
        })
        .select("id")
        .single();
      txnId = txn?.id ?? null;
    }
  }

  // 3. Upsert occurrence as paid (keeping current due_date intact)
  const paidCountBefore = item.paid_installments ?? 0;
  const currentInstallment = item.type === "emi" ? paidCountBefore + 1 : null;

  await supabase.from("obligation_occurrences").upsert(
    {
      user_id: userId,
      obligation_id: item.id,
      due_date: item.next_due_date,
      expected_amount: Number(item.amount),
      actual_amount: actualAmount,
      status: "paid",
      paid_at: paidDate,
      installment_number: currentInstallment,
      transaction_id: txnId,
    },
    { onConflict: "obligation_id,due_date" }
  );

  // 4. Mark current period paid WITHOUT advancing next_due_date until next month begins
  const newPaidInstallments = item.type === "emi" ? paidCountBefore + 1 : paidCountBefore;
  const emiFinished =
    item.type === "emi" &&
    item.total_installments != null &&
    newPaidInstallments >= item.total_installments;
  const isOneTime = item.cycle === "one_time";

  await supabase
    .from("obligations")
    .update({
      paid_installments: newPaidInstallments,
      is_paid_current: true,
      status: emiFinished || isOneTime ? "completed" : "active",
    })
    .eq("id", item.id);

  return { alreadyPaid: false };
}

/**
 * Rolls over paid active obligations ONLY once the next billing period/month has begun.
 */
export async function rolloverDueObligations(
  supabase: SupabaseClient,
  userId: string,
  obligations: PayableObligation[],
  todayIso: string
): Promise<boolean> {
  let rolledOver = false;

  for (const item of obligations) {
    if (item.status === "active" && item.is_paid_current) {
      const nextDue = advanceDueDate(item.next_due_date, item.cycle, item.due_day);
      if (shouldRolloverToNextCycle(nextDue, item.cycle, todayIso)) {
        const pastEnd = Boolean(item.end_date && nextDue && nextDue > item.end_date);
        const emiDone =
          item.type === "emi" &&
          item.total_installments != null &&
          (item.paid_installments ?? 0) >= item.total_installments;

        if (!nextDue || pastEnd || emiDone) {
          await supabase.from("obligations").update({ status: "completed" }).eq("id", item.id);
        } else {
          await supabase
            .from("obligations")
            .update({
              next_due_date: nextDue,
              is_paid_current: false,
              ...(item.type === "credit_card" ? { amount: 0 } : {}),
            })
            .eq("id", item.id);

          await supabase.from("obligation_occurrences").upsert(
            {
              user_id: userId,
              obligation_id: item.id,
              due_date: nextDue,
              expected_amount: item.type === "credit_card" ? 0 : Number(item.amount),
              status: "upcoming",
              installment_number: item.type === "emi" ? (item.paid_installments ?? 0) + 1 : null,
            },
            { onConflict: "obligation_id,due_date" }
          );
        }
        rolledOver = true;
      }
    }
  }

  return rolledOver;
}
