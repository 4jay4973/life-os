"use client";

import { useEffect, useState, useCallback } from "react";
import {
  Plus,
  CreditCard,
  CheckCircle2,
  Trash2,
  X,
  ChevronRight,
  ChevronDown,
  Pencil,
  Pause,
  Play,
  History,
  Landmark,
  Repeat,
  Smartphone,
  ShieldCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  computeEmiEndDate,
  computeInitialDueDate,
  computeInstallmentCount,
  estimateElapsedInstallments,
  getLocalTodayIso,
  monthlyEquivalent,
  type RecurrenceCycle,
} from "@/lib/recurrence";
import { recordObligationPayment, rolloverDueObligations } from "@/lib/payments";
import { computeCardStats } from "@/lib/card-stats";

type CommitmentType = "credit_card" | "bill" | "subscription" | "emi" | "upi_mandate" | "insurance" | "other";
type CommitmentStatus = "active" | "paused" | "completed" | "cancelled";
type PaymentMethod = "upi" | "bank_transfer" | "credit_card" | "cash" | "auto_debit";

type Obligation = {
  id: string;
  type: CommitmentType;
  name: string;
  category: string;
  last4: string | null;
  amount: number;
  is_variable: boolean;
  credit_limit: number | null;
  billing_day: number | null;
  min_amount_due: number | null;
  cycle: RecurrenceCycle;
  due_day: number;
  start_date: string;
  end_date: string | null;
  next_due_date: string;
  payment_method: PaymentMethod;
  credit_card_id: string | null;
  linked_account: string | null;
  status: CommitmentStatus;
  total_loan_amount: number | null;
  total_installments: number | null;
  paid_installments: number;
  interest_rate: number | null;
  is_paid_current: boolean;
};

type Occurrence = {
  id: string;
  obligation_id: string;
  due_date: string;
  expected_amount: number;
  actual_amount: number | null;
  status: "upcoming" | "paid" | "skipped";
  paid_at: string | null;
  installment_number: number | null;
};

type CardTxn = {
  id: string;
  obligation_id: string | null;
  credit_card_id: string | null;
  entry_type: "expense" | "card_settlement" | "refund";
  amount: number;
  category: string;
  note: string;
  occurred_at: string;
};

const COMMITMENT_CATEGORIES = ["Bills", "Loan/EMI", "Insurance", "Entertainment", "Food", "Travel", "Health", "Other"];

export default function RecurringCommitmentsPage() {
  const [items, setItems] = useState<Obligation[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [cardTxns, setCardTxns] = useState<CardTxn[]>([]);
  const [todayIso, setTodayIso] = useState("2026-12-03");

  const [filter, setFilter] = useState<"all" | "emi" | "credit_card" | "bills" | "upi_mandate">("all");
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<Obligation | null>(null);
  const [historyItem, setHistoryItem] = useState<Obligation | null>(null);

  // Mark Paid modal state
  const [payingItem, setPayingItem] = useState<Obligation | null>(null);
  const [actualPaidAmount, setActualPaidAmount] = useState("");
  const [paidDate, setPaidDate] = useState("");
  const [saving, setSaving] = useState(false);

  // Form state
  const [type, setType] = useState<CommitmentType>("bill");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Bills");
  const [amount, setAmount] = useState("");
  const [isVariable, setIsVariable] = useState(false);
  const [cycle, setCycle] = useState<RecurrenceCycle>("monthly");
  const [dueDay, setDueDay] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("upi");
  const [creditCardId, setCreditCardId] = useState("");
  const [linkedAccount, setLinkedAccount] = useState("");
  const [status, setStatus] = useState<CommitmentStatus>("active");

  // EMI fields
  const [totalLoanAmount, setTotalLoanAmount] = useState("");
  const [totalInstallments, setTotalInstallments] = useState("");
  const [paidInstallments, setPaidInstallments] = useState("0");
  const [interestRate, setInterestRate] = useState("");

  // Credit Card fields
  const [last4, setLast4] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [billingDay, setBillingDay] = useState("");
  const [minAmountDue, setMinAmountDue] = useState("");

  const loadData = useCallback(async () => {
    const today = getLocalTodayIso();
    setTodayIso(today);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const twoMonthsAgo = new Date(Date.now() - 62 * 86_400_000).toISOString();

      const [{ data: obligations }, { data: occRows }, { data: txns }] = await Promise.all([
        supabase
          .from("obligations")
          .select("*")
          .eq("user_id", user.id)
          .order("next_due_date", { ascending: true }),
        supabase
          .from("obligation_occurrences")
          .select("*")
          .eq("user_id", user.id)
          .order("due_date", { ascending: false }),
        supabase
          .from("transactions")
          .select("id, obligation_id, credit_card_id, entry_type, amount, category, note, occurred_at")
          .eq("user_id", user.id)
          .not("credit_card_id", "is", null)
          .gte("occurred_at", twoMonthsAgo)
          .order("occurred_at", { ascending: false }),
      ]);

      let loadedItems = (obligations ?? []) as Obligation[];
      const rolledOver = await rolloverDueObligations(supabase, user.id, loadedItems, today);

      if (rolledOver) {
        const [{ data: refreshed }, { data: refreshedOccs }] = await Promise.all([
          supabase
            .from("obligations")
            .select("*")
            .eq("user_id", user.id)
            .order("next_due_date", { ascending: true }),
          supabase
            .from("obligation_occurrences")
            .select("*")
            .eq("user_id", user.id)
            .order("due_date", { ascending: false }),
        ]);
        loadedItems = (refreshed ?? []) as Obligation[];
        setOccurrences((refreshedOccs ?? []) as Occurrence[]);
      } else {
        setOccurrences((occRows ?? []) as Occurrence[]);
      }

      setItems(loadedItems);
      setCardTxns((txns ?? []) as CardTxn[]);
    } catch {
      // Unconfigured fallback
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  function openAddModal() {
    setEditingId(null);
    setType("bill");
    setName("");
    setCategory("Bills");
    setAmount("");
    setIsVariable(false);
    setCycle("monthly");
    setDueDay("");
    setStartDate(todayIso);
    setEndDate("");
    setPaymentMethod("upi");
    setCreditCardId("");
    setLinkedAccount("");
    setStatus("active");
    setTotalLoanAmount("");
    setTotalInstallments("");
    setPaidInstallments("0");
    setInterestRate("");
    setLast4("");
    setCreditLimit("");
    setBillingDay("");
    setMinAmountDue("");
    setShowAdd(true);
  }

  function openEditModal(item: Obligation) {
    setEditingId(item.id);
    setType(item.type);
    setName(item.name);
    setCategory(item.category ?? "Bills");
    setAmount(String(item.amount));
    setIsVariable(Boolean(item.is_variable));
    setCycle(item.cycle);
    setDueDay(String(item.due_day));
    setStartDate(item.start_date ?? todayIso);
    setEndDate(item.end_date ?? "");
    setPaymentMethod(item.payment_method ?? "upi");
    setCreditCardId(item.credit_card_id ?? "");
    setLinkedAccount(item.linked_account ?? "");
    setStatus(item.status ?? "active");
    setTotalLoanAmount(item.total_loan_amount != null ? String(item.total_loan_amount) : "");
    setTotalInstallments(item.total_installments != null ? String(item.total_installments) : "");
    setPaidInstallments(String(item.paid_installments ?? 0));
    setInterestRate(item.interest_rate != null ? String(item.interest_rate) : "");
    setLast4(item.last4 ?? "");
    setCreditLimit(item.credit_limit != null ? String(item.credit_limit) : "");
    setBillingDay(item.billing_day != null ? String(item.billing_day) : "");
    setMinAmountDue(item.min_amount_due != null ? String(item.min_amount_due) : "");
    setShowAdd(true);
  }

  async function handleSaveCommitment(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    const numAmount = Number.parseFloat(amount) || 0;
    const day = Math.min(31, Math.max(1, Number.parseInt(dueDay, 10) || 1));
    const effectiveStart = startDate || todayIso;

    const totalInst = type === "emi" && totalInstallments ? Math.max(1, Number.parseInt(totalInstallments, 10)) : null;
    const paidInst = type === "emi" ? Math.max(0, Number.parseInt(paidInstallments, 10) || 0) : 0;
    const computedEnd =
      type === "emi" && totalInst ? computeEmiEndDate(effectiveStart, totalInst) : endDate || null;

    const nextDueDate = computeInitialDueDate(effectiveStart, day, todayIso);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const cleanLast4 = type === "credit_card" && /^[0-9]{4}$/.test(last4) ? last4 : null;

    const payload = {
      type,
      name: name.trim(),
      category: type === "emi" ? "Loan/EMI" : category,
      last4: cleanLast4,
      amount: numAmount,
      is_variable: isVariable,
      credit_limit: type === "credit_card" && creditLimit ? Number.parseFloat(creditLimit) : null,
      billing_day:
        type === "credit_card" && billingDay
          ? Math.min(31, Math.max(1, Number.parseInt(billingDay, 10) || 1))
          : null,
      min_amount_due: type === "credit_card" && minAmountDue ? Number.parseFloat(minAmountDue) : null,
      cycle,
      due_day: day,
      start_date: effectiveStart,
      end_date: computedEnd,
      next_due_date: nextDueDate,
      payment_method: paymentMethod,
      credit_card_id: type !== "credit_card" && paymentMethod === "credit_card" ? creditCardId || null : null,
      linked_account: linkedAccount.trim() || null,
      status: type === "emi" && totalInst && paidInst >= totalInst ? "completed" : status,
      total_loan_amount: type === "emi" && totalLoanAmount ? Number.parseFloat(totalLoanAmount) : null,
      total_installments: totalInst,
      paid_installments: paidInst,
      interest_rate: type === "emi" && interestRate ? Number.parseFloat(interestRate) : null,
    };

    if (editingId) {
      const { error } = await supabase.from("obligations").update(payload).eq("id", editingId);
      if (!error) {
        setShowAdd(false);
        setEditingId(null);
        loadData();
      }
      return;
    }

    const { data: created, error } = await supabase
      .from("obligations")
      .insert({
        ...payload,
        user_id: user.id,
        next_due_date: nextDueDate,
      })
      .select("id")
      .single();

    if (!error && created) {
      if (payload.status === "active") {
        await supabase.from("obligation_occurrences").upsert(
          {
            user_id: user.id,
            obligation_id: created.id,
            due_date: nextDueDate,
            expected_amount: numAmount,
            status: "upcoming",
            installment_number: type === "emi" ? paidInst + 1 : null,
          },
          { onConflict: "obligation_id,due_date" }
        );
      }
      setShowAdd(false);
      loadData();
    }
    } finally {
      setSaving(false);
    }
  }

  function openPayModal(item: Obligation) {
    setPayingItem(item);
    const defaultAmt = item.type === "credit_card" ? getCardStats(item).currentBillDue : Number(item.amount);
    setActualPaidAmount(String(defaultAmt));
    setPaidDate(todayIso);
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingItem || saving) return;

    setSaving(true);
    try {
      const actual = Number.parseFloat(actualPaidAmount) || 0;
      const payDate = paidDate || todayIso;
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const expectedDue =
        payingItem.type === "credit_card"
          ? getCardStats(payingItem).currentBillDue
          : Number(payingItem.amount);

      await recordObligationPayment({
        supabase,
        userId: user.id,
        item: payingItem,
        actualAmount: actual,
        paidDate: payDate,
        expectedDueAmount: expectedDue,
      });

      setPayingItem(null);
      setSelectedCard(null);
      loadData();
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(item: Obligation) {
    const nextStatus: CommitmentStatus = item.status === "active" ? "paused" : "active";
    const supabase = createClient();
    await supabase.from("obligations").update({ status: nextStatus }).eq("id", item.id);
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: nextStatus } : i)));
  }

  async function handleDelete(id: string) {
    const supabase = createClient();
    await supabase.from("obligations").delete().eq("id", id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (selectedCard?.id === id) setSelectedCard(null);
  }

  function getCardStats(card: Obligation) {
    return computeCardStats(card, cardTxns, items);
  }

  function getPayableAmount(item: Obligation): number {
    return item.type === "credit_card" ? getCardStats(item).currentBillDue : Number(item.amount);
  }

  const activeItems = items.filter((i) => i.status === "active");
  const overdueItems = activeItems.filter(
    (i) => !i.is_paid_current && i.next_due_date < todayIso && getPayableAmount(i) > 0
  );
  const currentMonthPrefix = todayIso.slice(0, 7);
  const upcomingThisMonth = activeItems.filter(
    (i) => !i.is_paid_current && i.next_due_date.slice(0, 7) <= currentMonthPrefix && getPayableAmount(i) > 0
  );
  const upcomingTotal = upcomingThisMonth.reduce((s, i) => s + getPayableAmount(i), 0);
  const monthlyCommitted = Math.round(
    activeItems.reduce((s, i) => s + monthlyEquivalent(getPayableAmount(i), i.cycle), 0)
  );

  const filtered = items
    .filter((i) => {
      if (filter === "all") return true;
      if (filter === "bills") {
        return i.type === "bill" || i.type === "subscription" || i.type === "insurance" || i.type === "other";
      }
      return i.type === filter;
    })
    .sort((a, b) => {
      // Unpaid active items first, Paid items at bottom, Completed/Paused after
      const rank = (x: Obligation) =>
        x.status === "active" && !x.is_paid_current
          ? 0
          : x.status === "active" && x.is_paid_current
            ? 1
            : 2;
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.next_due_date.localeCompare(b.next_due_date);
    });

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold tracking-[-0.3px] text-deep-slate">Recurring &amp; Cards</h1>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-green text-on-emerald-green text-[13px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add New
        </button>
      </header>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-crisp-white border border-slate-border">
          <p className="text-[11px] font-medium text-slate-muted">Due This Month</p>
          <p className="text-[18px] font-bold text-deep-slate tabular-nums mt-0.5">
            ₹{upcomingTotal.toLocaleString("en-IN")}
          </p>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            <span className="px-2 py-0.5 rounded-full bg-amber-tint text-amber-alert text-[11px] font-semibold">
              {upcomingThisMonth.length} due
            </span>
            {overdueItems.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-error-tint text-error text-[11px] font-semibold">
                {overdueItems.length} overdue
              </span>
            )}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-deep-slate text-crisp-white">
          <p className="text-[11px] font-medium text-slate-subtle">Monthly Committed</p>
          <p className="text-[18px] font-bold tabular-nums mt-0.5">
            ₹{monthlyCommitted.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-subtle mt-1.5">
            {activeItems.length} active schedules
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["emi", "EMIs"],
            ["credit_card", "Credit Cards"],
            ["bills", "Bills & Subs"],
            ["upi_mandate", "UPI Mandates"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors ${
              filter === val
                ? "bg-deep-slate text-crisp-white border-deep-slate"
                : "bg-crisp-white text-slate-muted border-slate-border"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Commitment List */}
      <section className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="p-6 rounded-2xl bg-crisp-white border border-slate-border text-center text-[13px] text-slate-muted">
            No recurring commitments here yet. Tap <strong>+ Add New</strong> to add an EMI, bill, card, or UPI mandate.
          </div>
        ) : (
          filtered.map((item) => {
            const isCard = item.type === "credit_card";
            const isEmi = item.type === "emi";
            const isUpi = item.type === "upi_mandate";
            const isPaid = item.is_paid_current || item.status === "completed";
            const payableAmount = getPayableAmount(item);
            const isOverdue = !isPaid && item.status === "active" && item.next_due_date < todayIso && payableAmount > 0;
            const stats = isCard ? getCardStats(item) : null;
            const emiPct =
              isEmi && item.total_installments
                ? Math.min(100, Math.round((item.paid_installments / item.total_installments) * 100))
                : 0;

            return (
              <article
                key={item.id}
                className={`p-4 rounded-2xl border flex flex-col gap-3 ${
                  isPaid
                    ? "bg-emerald-tint/30 border-emerald-green/40"
                    : isOverdue
                      ? "bg-crisp-white border-error/60"
                      : "bg-crisp-white border-slate-border"
                } ${item.status === "paused" ? "opacity-75" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`flex items-start gap-3 min-w-0 flex-1 ${isCard ? "cursor-pointer" : ""}`}
                    onClick={() => isCard && setSelectedCard(item)}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isPaid
                          ? "bg-emerald-tint text-emerald-deep"
                          : isOverdue
                            ? "bg-error-tint text-error"
                            : "bg-amber-tint text-amber-alert"
                      }`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : isEmi ? (
                        <Landmark className="w-5 h-5" />
                      ) : isUpi ? (
                        <Smartphone className="w-5 h-5" />
                      ) : isCard ? (
                        <CreditCard className="w-5 h-5" />
                      ) : item.type === "insurance" ? (
                        <ShieldCheck className="w-5 h-5" />
                      ) : (
                        <Repeat className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-deep-slate truncate flex items-center gap-1">
                        <span>
                          {item.name} {item.last4 ? `••${item.last4}` : ""}
                        </span>
                        {isCard && <ChevronRight className="w-4 h-4 text-slate-muted shrink-0" />}
                      </h3>
                      <p className="text-[12px] text-slate-muted tabular-nums">
                        ₹{Number(item.amount).toLocaleString("en-IN")} • {item.cycle} • due {item.next_due_date}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        <span className="px-2 py-0.5 rounded bg-slate-track text-[10px] font-medium text-slate-muted">
                          {item.category}
                        </span>
                        {isOverdue && (
                          <span className="px-2 py-0.5 rounded bg-error-tint text-[10px] font-semibold text-error">
                            Overdue
                          </span>
                        )}
                        {item.is_variable && (
                          <span className="px-2 py-0.5 rounded bg-amber-tint text-[10px] font-medium text-amber-alert">
                            Variable
                          </span>
                        )}
                        {item.status !== "active" && (
                          <span className="px-2 py-0.5 rounded bg-slate-track text-[10px] font-semibold text-deep-slate uppercase">
                            {item.status}
                          </span>
                        )}
                        {isUpi && item.linked_account && (
                          <span className="px-2 py-0.5 rounded bg-emerald-tint text-[10px] font-medium text-emerald-deep">
                            {item.linked_account}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* EMI Installment Progress */}
                {isEmi && item.total_installments != null && (
                  <div className="pt-2 border-t border-slate-border flex flex-col gap-1.5">
                    <div className="flex justify-between text-[11px] text-slate-muted tabular-nums">
                      <span>
                        <strong className="text-deep-slate">{item.paid_installments}/{item.total_installments}</strong> Paid (
                        {Math.max(0, item.total_installments - item.paid_installments)} Remaining)
                      </span>
                      {item.end_date && <span>Ends {item.end_date}</span>}
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-track overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-green" style={{ width: `${emiPct}%` }} />
                    </div>
                  </div>
                )}

                {/* Credit Card Limit & Utilization Bar */}
                {isCard && stats && stats.limit != null && (
                  <button
                    type="button"
                    onClick={() => setSelectedCard(item)}
                    className="w-full text-left pt-2 border-t border-slate-border flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <span className="text-slate-muted">
                        Used: <strong className="text-deep-slate">₹{stats.totalUsed.toLocaleString("en-IN")}</strong>
                        {stats.emiBlocked > 0 && (
                          <span className="text-[11px] text-slate-muted"> (EMI: ₹{stats.emiBlocked.toLocaleString("en-IN")})</span>
                        )}
                      </span>
                      <span className={stats.utilPct > 30 ? "text-amber-alert font-semibold" : "text-emerald-deep font-medium"}>
                        Left: ₹{stats.remaining?.toLocaleString("en-IN")} ({stats.utilPct}%)
                      </span>
                    </div>
                    {(stats.currentBillDue > 0 || stats.cycleSettlements > 0) && (
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="text-slate-muted">
                          Bill Due: <strong className="text-deep-slate">₹{stats.currentBillDue.toLocaleString("en-IN")}</strong>
                        </span>
                        {stats.cycleSettlements > 0 && (
                          <span className="text-emerald-deep font-medium">
                            Paid: ₹{stats.cycleSettlements.toLocaleString("en-IN")}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="w-full h-1.5 rounded-full bg-slate-track overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          stats.utilPct > 70 ? "bg-error" : stats.utilPct > 30 ? "bg-amber-alert" : "bg-emerald-green"
                        }`}
                        style={{ width: `${stats.utilPct}%` }}
                      />
                    </div>
                  </button>
                )}

                {/* Action Row */}
                <div className="pt-2 border-t border-slate-border flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label="Edit schedule"
                      className="p-1.5 rounded-lg text-slate-muted hover:text-deep-slate hover:bg-slate-track"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {item.status !== "completed" && (
                      <button
                        type="button"
                        onClick={() => toggleStatus(item)}
                        aria-label={item.status === "active" ? "Pause" : "Resume"}
                        className="p-1.5 rounded-lg text-slate-muted hover:text-deep-slate hover:bg-slate-track"
                      >
                        {item.status === "active" ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHistoryItem(item)}
                      aria-label="Payment history"
                      className="p-1.5 rounded-lg text-slate-muted hover:text-deep-slate hover:bg-slate-track"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      aria-label="Delete"
                      className="p-1.5 rounded-lg text-slate-muted hover:text-error hover:bg-error-tint"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isCard && stats && stats.cycleSettlements > 0 && stats.currentBillDue > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-tint text-amber-alert text-[11px] font-semibold">
                        Partially Paid
                      </span>
                    )}
                    {isPaid ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-tint text-emerald-deep text-[12px] font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {item.status === "completed" ? "Completed" : "Paid"}
                      </span>
                    ) : item.status === "active" && payableAmount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openPayModal(item)}
                        className="px-3.5 py-1.5 rounded-full bg-emerald-tint text-emerald-deep text-[12px] font-semibold hover:bg-emerald-green hover:text-on-emerald-green transition-colors"
                      >
                        {isCard ? "Pay Bill" : "Mark Paid"}
                      </button>
                    ) : item.status === "active" ? (
                      <span className="px-3 py-1 rounded-full bg-slate-track text-slate-muted text-[11px] font-medium">
                        No bill due
                      </span>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      <p className="text-center text-[11px] text-slate-muted">
        Only card nicknames &amp; due dates are stored—never card numbers or CVVs.
      </p>

      {/* Mark Paid Modal (Actual Amount & Date) */}
      {payingItem && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[18px] font-bold text-deep-slate">
                  {payingItem.type === "credit_card" ? "Pay Card Bill" : "Record Payment"}
                </h2>
                <p className="text-[12px] text-slate-muted">
                  {payingItem.name} • Due {payingItem.next_due_date}
                </p>
              </div>
              <button type="button" onClick={() => setPayingItem(null)} className="p-1 text-slate-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmPayment} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">
                  Actual Amount Paid (₹) {payingItem.is_variable ? "(Variable bill)" : ""}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={actualPaidAmount}
                  onChange={(e) => setActualPaidAmount(e.target.value)}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[15px]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Payment Date</span>
                <input
                  type="date"
                  required
                  value={paidDate}
                  onChange={(e) => setPaidDate(e.target.value)}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                />
              </label>
              <p className="text-[11px] text-slate-muted">
                This records only this cycle&apos;s payment and automatically schedules the next due date.
              </p>
              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-12 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white disabled:opacity-60"
              >
                {saving ? "Saving..." : "Confirm Paid"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Payment History Modal */}
      {historyItem && (() => {
        const itemOccs = occurrences.filter((o) => o.obligation_id === historyItem.id);
        return (
          <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
            <div className="w-full max-w-[390px] max-h-[80vh] overflow-y-auto bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[18px] font-bold text-deep-slate">{historyItem.name} History</h2>
                <button type="button" onClick={() => setHistoryItem(null)} className="p-1 text-slate-muted">
                  <X className="w-5 h-5" />
                </button>
              </div>
              {itemOccs.length === 0 ? (
                <p className="text-[13px] text-slate-muted">No payment records logged yet.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {itemOccs.map((occ) => (
                    <div
                      key={occ.id}
                      className="p-3 rounded-xl bg-soft-off-white border border-slate-border flex items-center justify-between text-[13px]"
                    >
                      <div>
                        <p className="font-semibold text-deep-slate">
                          {occ.installment_number ? `Installment #${occ.installment_number}` : `Due ${occ.due_date}`}
                        </p>
                        <p className="text-[11px] text-slate-muted">
                          {occ.status === "paid" ? `Paid on ${occ.paid_at}` : `Upcoming (${occ.due_date})`}
                        </p>
                      </div>
                      <span
                        className={`font-bold tabular-nums ${
                          occ.status === "paid" ? "text-emerald-deep" : "text-amber-alert"
                        }`}
                      >
                        ₹{Number(occ.actual_amount ?? occ.expected_amount).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Card Mini-Statement Modal */}
      {selectedCard && (() => {
        const stats = getCardStats(selectedCard);
        return (
          <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
            <div className="w-full max-w-[390px] max-h-[85vh] overflow-y-auto bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[18px] font-bold text-deep-slate">
                    {selectedCard.name} {selectedCard.last4 ? `••${selectedCard.last4}` : ""}
                  </h2>
                  <p className="text-[12px] text-slate-muted">
                    Statement day: {selectedCard.billing_day ?? 1} • Due day: {selectedCard.due_day}
                    {selectedCard.min_amount_due ? ` • Min due: ₹${selectedCard.min_amount_due}` : ""}
                  </p>
                </div>
                <button type="button" onClick={() => setSelectedCard(null)} className="p-1 text-slate-muted">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {stats.limit != null && (
                <div className="p-4 rounded-2xl bg-deep-slate text-crisp-white flex flex-col gap-2">
                  <div className="flex justify-between text-[12px] text-slate-subtle">
                    <span>Total Limit: ₹{stats.limit.toLocaleString("en-IN")}</span>
                    <span>{stats.utilPct}% used</span>
                  </div>
                  <p className="text-[22px] font-bold tabular-nums">
                    ₹{stats.remaining?.toLocaleString("en-IN")}{" "}
                    <span className="text-[13px] font-normal text-slate-subtle">available</span>
                  </p>
                  {stats.utilPct > 30 && (
                    <p className="text-[11px] text-amber-tint">
                      Heads up: Crossing 30% utilization can temporarily dip your CIBIL score.
                    </p>
                  )}
                </div>
              )}

              {stats.activeEmis.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-[13px] font-semibold text-deep-slate">
                    Active EMIs Blocked on Card (₹{stats.emiBlocked.toLocaleString("en-IN")})
                  </h3>
                  {stats.activeEmis.map((emi) => {
                    const rem =
                      emi.total_installments != null
                        ? Math.max(0, emi.total_installments - emi.paid_installments)
                        : 1;
                    return (
                      <div
                        key={emi.id}
                        className="p-3 rounded-xl bg-amber-tint/40 border border-slate-border flex items-center justify-between text-[13px]"
                      >
                        <div>
                          <p className="font-medium text-deep-slate">{emi.name}</p>
                          <p className="text-[11px] text-slate-muted">
                            {emi.paid_installments}/{emi.total_installments ?? "?"} Paid ({rem} Remaining × ₹
                            {Number(emi.amount).toLocaleString("en-IN")})
                          </p>
                        </div>
                        <span className="font-semibold text-deep-slate tabular-nums">
                          ₹{(rem * Number(emi.amount)).toLocaleString("en-IN")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <h3 className="text-[13px] font-semibold text-deep-slate">Current Cycle Transactions</h3>
                {stats.txnsInCycle.length === 0 ? (
                  <p className="text-[12px] text-slate-muted p-3 rounded-xl bg-soft-off-white">
                    No expenses tagged to this card yet. Log one via Expenses → Payment Method, or Telegram (e.g. &quot;450 coffee on {selectedCard.name}&quot;).
                  </p>
                ) : (
                  stats.txnsInCycle.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl bg-soft-off-white border border-slate-border flex items-center justify-between text-[13px]"
                    >
                      <div>
                        <p className="font-medium text-deep-slate">{t.note || t.category}</p>
                        <p className="text-[11px] text-slate-muted">
                          {t.occurred_at.slice(0, 10)} • {t.category}
                          {t.entry_type === "card_settlement"
                            ? " • Bill Payment"
                            : t.entry_type === "refund"
                              ? " • Refund"
                              : ""}
                        </p>
                      </div>
                      <span
                        className={`font-semibold tabular-nums ${
                          t.entry_type === "card_settlement" || t.entry_type === "refund"
                            ? "text-emerald-deep"
                            : "text-deep-slate"
                        }`}
                      >
                        {t.entry_type === "card_settlement" || t.entry_type === "refund" ? "-" : ""}₹
                        {Number(t.amount).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {stats.currentBillDue > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const card = selectedCard;
                    setSelectedCard(null);
                    openPayModal(card);
                  }}
                  className="w-full min-h-12 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors"
                >
                  Pay Card Bill (₹{stats.currentBillDue.toLocaleString("en-IN")})
                </button>
              ) : (
                <div className="w-full min-h-11 rounded-2xl bg-slate-track text-slate-muted font-medium text-[13px] flex items-center justify-center">
                  Current Bill Settled (₹0 due)
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Add / Edit Recurring Commitment Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] max-h-[90vh] overflow-y-auto bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-deep-slate">
                {editingId ? "Edit Commitment" : "Add Recurring Commitment"}
              </h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCommitment} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Commitment Type</span>
                <div className="relative">
                  <select
                    value={type}
                    onChange={(e) => {
                      const next = e.target.value as CommitmentType;
                      setType(next);
                      if (!editingId) {
                        if (next === "insurance") {
                          setCategory("Insurance");
                          setCycle("yearly");
                        } else if (next === "emi") {
                          setCategory("Loan/EMI");
                          setCycle("monthly");
                        }
                      }
                    }}
                    className="w-full min-h-11 pl-4 pr-9 rounded-xl border border-slate-border text-[14px] bg-crisp-white appearance-none"
                  >
                    <option value="emi">EMI (Home, Car, Phone Loan)</option>
                    <option value="bill">Monthly Bill (WiFi, Electricity, Milk, Rent)</option>
                    <option value="subscription">Subscription (Netflix, Spotify)</option>
                    <option value="insurance">Insurance (Health, Term, Vehicle)</option>
                    <option value="credit_card">Credit Card</option>
                    <option value="upi_mandate">UPI Mandate / Auto-Debit</option>
                    <option value="other">Other Recurring Expense</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Payment Name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Home Loan EMI, WiFi Bill, HDFC Millennia"
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Category</span>
                  <div className="relative">
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full min-h-11 pl-3 pr-9 rounded-xl border border-slate-border text-[14px] bg-crisp-white appearance-none"
                    >
                      {COMMITMENT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Frequency</span>
                  <div className="relative">
                    <select
                      value={cycle}
                      onChange={(e) => setCycle(e.target.value as RecurrenceCycle)}
                      className="w-full min-h-11 pl-3 pr-9 rounded-xl border border-slate-border text-[14px] bg-crisp-white appearance-none"
                    >
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="yearly">Annually</option>
                      <option value="one_time">One Time</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">
                    {type === "emi" ? "Monthly EMI (₹)" : type === "credit_card" ? "Current Bill (₹)" : "Amount (₹)"}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g., 1500"
                    className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Due Day (1–31)</span>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    placeholder="e.g., 5"
                    className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                  />
                </label>
              </div>

              {type !== "emi" && type !== "credit_card" && (
                <label className="flex items-center gap-2 text-[13px] text-deep-slate cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isVariable}
                    onChange={(e) => setIsVariable(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-subtle text-emerald-green"
                  />
                  <span>Variable amount each month (e.g., Electricity, Milk)</span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Start Date</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setStartDate(nextStart);
                      if (type === "emi" && nextStart) {
                        if (totalInstallments) {
                          const count = Math.max(1, Number.parseInt(totalInstallments, 10) || 1);
                          setEndDate(computeEmiEndDate(nextStart, count));
                        } else if (endDate) {
                          setTotalInstallments(String(computeInstallmentCount(nextStart, endDate)));
                        }
                        if (paidInstallments === "0" || !editingId) {
                          setPaidInstallments(String(estimateElapsedInstallments(nextStart, todayIso)));
                        }
                      }
                    }}
                    className="w-full min-h-11 px-3 rounded-xl border border-slate-border text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Payment Method</span>
                  <div className="relative">
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full min-h-11 pl-3 pr-9 rounded-xl border border-slate-border text-[13px] bg-crisp-white appearance-none"
                    >
                      <option value="upi">UPI</option>
                      <option value="auto_debit">Auto-Debit / Mandate</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="credit_card">Credit Card</option>
                      <option value="cash">Cash</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </label>
              </div>

              {type !== "credit_card" && paymentMethod === "credit_card" && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Select Credit Card</span>
                  {items.filter((i) => i.type === "credit_card").length === 0 ? (
                    <div className="p-3 rounded-xl bg-amber-tint text-amber-alert text-[12px] flex items-center justify-between">
                      <span>No credit cards saved yet.</span>
                      <button
                        type="button"
                        onClick={() => setType("credit_card")}
                        className="font-semibold underline"
                      >
                        Add Credit Card →
                      </button>
                    </div>
                  ) : (
                    <div className="relative">
                      <select
                        required
                        value={creditCardId}
                        onChange={(e) => setCreditCardId(e.target.value)}
                        className="w-full min-h-11 pl-4 pr-9 rounded-xl border border-slate-border text-[14px] bg-crisp-white appearance-none"
                      >
                        <option value="">Choose a saved card...</option>
                        {items
                          .filter((i) => i.type === "credit_card")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              💳 {c.name} {c.last4 ? `••${c.last4}` : ""}
                            </option>
                          ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  )}
                </label>
              )}

              {/* EMI Specific Fields */}
              {type === "emi" && (
                <div className="p-3.5 rounded-2xl bg-soft-off-white border border-slate-border flex flex-col gap-3">
                  <p className="text-[12px] font-semibold text-deep-slate">EMI Details</p>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Total Loan (₹)</span>
                      <input
                        type="number"
                        min="0"
                        value={totalLoanAmount}
                        onChange={(e) => setTotalLoanAmount(e.target.value)}
                        placeholder="e.g., 500000"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Interest % (Opt)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={interestRate}
                        onChange={(e) => setInterestRate(e.target.value)}
                        placeholder="e.g., 8.5"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Total Installments</span>
                      <input
                        type="number"
                        min="1"
                        required
                        value={totalInstallments}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTotalInstallments(val);
                          const count = Number.parseInt(val, 10);
                          if (count > 0) {
                            setEndDate(computeEmiEndDate(startDate || todayIso, count));
                          }
                        }}
                        placeholder="e.g., 36"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Till Date (End Date)</span>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEndDate(val);
                          if (val) {
                            setTotalInstallments(String(computeInstallmentCount(startDate || todayIso, val)));
                          }
                        }}
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-muted">Already Paid Installments</span>
                    <input
                      type="number"
                      min="0"
                      value={paidInstallments}
                      onChange={(e) => setPaidInstallments(e.target.value)}
                      placeholder="e.g., 0"
                      className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                    />
                  </label>
                </div>
              )}

              {/* Credit Card Specific Fields */}
              {type === "credit_card" && (
                <div className="p-3.5 rounded-2xl bg-soft-off-white border border-slate-border flex flex-col gap-3">
                  <p className="text-[12px] font-semibold text-deep-slate">Credit Card Details</p>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Credit Limit (₹)</span>
                      <input
                        type="number"
                        min="0"
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                        placeholder="e.g., 200000"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Last 4 Digits</span>
                      <input
                        type="text"
                        maxLength={4}
                        pattern="[0-9]{4}"
                        value={last4}
                        onChange={(e) => setLast4(e.target.value)}
                        placeholder="e.g., 4821"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Billing Day (1–31)</span>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={billingDay}
                        onChange={(e) => setBillingDay(e.target.value)}
                        placeholder="e.g., 15"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-slate-muted">Min Due (₹, Opt)</span>
                      <input
                        type="number"
                        min="0"
                        value={minAmountDue}
                        onChange={(e) => setMinAmountDue(e.target.value)}
                        placeholder="e.g., 500"
                        className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* UPI Mandate Specific Fields */}
              {type === "upi_mandate" && (
                <div className="p-3.5 rounded-2xl bg-soft-off-white border border-slate-border flex flex-col gap-3">
                  <p className="text-[12px] font-semibold text-deep-slate">UPI Mandate Details</p>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-muted">Linked Bank Account</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={linkedAccount}
                      onChange={(e) => setLinkedAccount(e.target.value)}
                      placeholder="e.g., HDFC Savings ••9120"
                      className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-muted">End Date (Optional)</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full min-h-10 px-3 rounded-xl border border-slate-border text-[13px] bg-crisp-white"
                    />
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-12 mt-1 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors disabled:opacity-60"
              >
                {saving ? "Saving..." : editingId ? "Update Commitment" : "Save Commitment"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
