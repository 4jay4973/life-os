export type CardObligationInput = {
  id: string;
  amount: number;
  credit_limit: number | null;
  billing_day: number | null;
  status: string;
  is_paid_current: boolean;
};

export type LinkedEmiInput = {
  id: string;
  name: string;
  type: string;
  amount: number;
  status: string;
  credit_card_id: string | null;
  total_installments: number | null;
  paid_installments: number;
};

export type CardTxnInput = {
  id: string;
  obligation_id?: string | null;
  credit_card_id: string | null;
  entry_type: "expense" | "card_settlement" | "refund";
  amount: number;
  category: string;
  note: string;
  occurred_at: string;
};

export function getCycleStartIso(billingDay: number | null, now: Date = new Date()): string {
  const day = billingDay ?? 1;
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth();
  if (now.getUTCDate() < day) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const clamped = Math.min(day, daysInMonth);
  return new Date(Date.UTC(year, month, clamped)).toISOString();
}

export function computeCardStats(
  card: CardObligationInput,
  allCardTxns: CardTxnInput[],
  allObligations: LinkedEmiInput[],
  now: Date = new Date()
) {
  const cycleStart = getCycleStartIso(card.billing_day, now);
  const txnsInCycle = allCardTxns.filter(
    (t) => t.credit_card_id === card.id && t.occurred_at >= cycleStart
  );

  // Only direct card swipes (not already-paid recurring EMIs/bills) add to unpaid Bill Due
  const cycleExpenses = txnsInCycle
    .filter(
      (t) =>
        t.entry_type === "expense" &&
        (!t.obligation_id || t.obligation_id === card.id)
    )
    .reduce((s, t) => s + Number(t.amount), 0);

  const cycleRefunds = txnsInCycle
    .filter((t) => t.entry_type === "refund")
    .reduce((s, t) => s + Number(t.amount), 0);

  const cycleSettlements = txnsInCycle
    .filter((t) => t.entry_type === "card_settlement")
    .reduce((s, t) => s + Number(t.amount), 0);

  // Remaining unbilled EMI installments on this card block credit limit
  const activeEmis = allObligations.filter(
    (o) => o.type === "emi" && o.status === "active" && o.credit_card_id === card.id
  );
  const emiBlocked = activeEmis.reduce((sum, emi) => {
    const remainingCount =
      emi.total_installments != null
        ? Math.max(0, emi.total_installments - (emi.paid_installments ?? 0))
        : 1;
    return sum + remainingCount * Number(emi.amount);
  }, 0);

  const openingBill = card.is_paid_current || card.status === "completed" ? 0 : Number(card.amount);
  const currentBillDue = Math.max(0, openingBill + cycleExpenses - cycleRefunds - cycleSettlements);
  const totalUsed = Math.max(0, currentBillDue + emiBlocked);

  const limit = card.credit_limit ? Number(card.credit_limit) : null;
  const remaining = limit != null ? Math.max(0, limit - totalUsed) : null;
  const utilPct = limit && limit > 0 ? Math.min(100, Math.round((totalUsed / limit) * 100)) : 0;

  return {
    txnsInCycle,
    activeEmis,
    cycleExpenses,
    cycleRefunds,
    cycleSettlements,
    emiBlocked,
    currentBillDue,
    totalUsed,
    limit,
    remaining,
    utilPct,
  };
}
