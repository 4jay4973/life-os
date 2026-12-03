"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, CreditCard, CheckCircle2, Trash2, X, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Obligation = {
  id: string;
  type: "credit_card" | "bill" | "subscription";
  name: string;
  last4: string | null;
  amount: number;
  credit_limit: number | null;
  billing_day: number | null;
  cycle: "monthly" | "yearly" | "one_time";
  due_day: number;
  next_due_date: string;
  is_paid_current: boolean;
};

type CardTxn = {
  id: string;
  obligation_id: string | null;
  amount: number;
  category: string;
  note: string;
  occurred_at: string;
};

function getCycleStartIso(billingDay: number | null): string {
  const now = new Date();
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

export default function BillsPage() {
  const [items, setItems] = useState<Obligation[]>([]);
  const [cardTxns, setCardTxns] = useState<CardTxn[]>([]);
  const [filter, setFilter] = useState<"all" | "credit_card" | "bill" | "subscription">("all");
  const [showAdd, setShowAdd] = useState(false);
  const [selectedCard, setSelectedCard] = useState<Obligation | null>(null);

  const [type, setType] = useState<"credit_card" | "bill" | "subscription">("credit_card");
  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [billingDay, setBillingDay] = useState("");
  const [cycle, setCycle] = useState<"monthly" | "yearly" | "one_time">("monthly");

  const loadBills = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const twoMonthsAgo = new Date(Date.now() - 62 * 86_400_000).toISOString();

      const [{ data: obligations }, { data: txns }] = await Promise.all([
        supabase
          .from("obligations")
          .select("*")
          .eq("user_id", user.id)
          .order("next_due_date", { ascending: true }),
        supabase
          .from("transactions")
          .select("id, obligation_id, amount, category, note, occurred_at")
          .eq("user_id", user.id)
          .not("obligation_id", "is", null)
          .gte("occurred_at", twoMonthsAgo)
          .order("occurred_at", { ascending: false }),
      ]);

      setItems((obligations ?? []) as Obligation[]);
      setCardTxns((txns ?? []) as CardTxn[]);
    } catch {
      // Unconfigured fallback
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadBills();
    });
    return () => {
      active = false;
    };
  }, [loadBills]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const numAmount = Number.parseFloat(amount) || 0;
    const day = Math.min(31, Math.max(1, Number.parseInt(dueDay, 10) || 1));

    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, daysInMonth);
    const nextDueDate = new Date(Date.UTC(year, month, clampedDay)).toISOString().slice(0, 10);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const cleanLast4 = type === "credit_card" && /^[0-9]{4}$/.test(last4) ? last4 : null;
    const parsedLimit = type === "credit_card" && creditLimit ? Number.parseFloat(creditLimit) : null;
    const parsedBillingDay =
      type === "credit_card" && billingDay
        ? Math.min(31, Math.max(1, Number.parseInt(billingDay, 10) || 1))
        : null;

    const { error } = await supabase.from("obligations").insert({
      user_id: user.id,
      type,
      name: name.trim(),
      last4: cleanLast4,
      amount: numAmount,
      credit_limit: parsedLimit,
      billing_day: parsedBillingDay,
      cycle,
      due_day: day,
      next_due_date: nextDueDate,
    });

    if (!error) {
      setName("");
      setLast4("");
      setAmount("");
      setDueDay("");
      setCreditLimit("");
      setBillingDay("");
      setShowAdd(false);
      loadBills();
    }
  }

  async function togglePaid(item: Obligation) {
    const supabase = createClient();
    const markingPaid = !item.is_paid_current;
    await supabase
      .from("obligations")
      .update({ is_paid_current: markingPaid })
      .eq("id", item.id);

    // For bills/subscriptions, auto-log to Expenses once per month.
    // For credit cards, swipes are already logged in Expenses—avoid double counting!
    if (markingPaid && item.type !== "credit_card" && Number(item.amount) > 0) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;
        const { data: existing } = await supabase
          .from("transactions")
          .select("id")
          .eq("user_id", user.id)
          .eq("obligation_id", item.id)
          .gte("occurred_at", monthStart)
          .limit(1);

        if (!existing || existing.length === 0) {
          await supabase.from("transactions").insert({
            user_id: user.id,
            obligation_id: item.id,
            amount: Number(item.amount),
            category: item.type === "subscription" ? "Entertainment" : "Bills",
            note: `${item.name} (Paid)`,
            source: "web",
          });
        }
      }
    }

    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, is_paid_current: markingPaid } : i))
    );
    if (selectedCard?.id === item.id) {
      setSelectedCard({ ...selectedCard, is_paid_current: markingPaid });
    }
  }

  async function handleDelete(id: string) {
    const supabase = createClient();
    await supabase.from("obligations").delete().eq("id", id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (selectedCard?.id === id) setSelectedCard(null);
  }

  function getCardStats(card: Obligation) {
    const cycleStart = getCycleStartIso(card.billing_day);
    const txnsInCycle = cardTxns.filter(
      (t) => t.obligation_id === card.id && t.occurred_at >= cycleStart
    );
    const swipedSpend = txnsInCycle.reduce((s, t) => s + Number(t.amount), 0);
    const totalUsed = swipedSpend + (card.is_paid_current ? 0 : Number(card.amount));
    const limit = card.credit_limit ? Number(card.credit_limit) : null;
    const remaining = limit != null ? Math.max(0, limit - totalUsed) : null;
    const utilPct = limit && limit > 0 ? Math.min(100, Math.round((totalUsed / limit) * 100)) : 0;
    return { txnsInCycle, totalUsed, limit, remaining, utilPct };
  }

  const unpaid = items.filter((i) => !i.is_paid_current);
  const unpaidTotal = unpaid.reduce((s, i) => s + Number(i.amount), 0);
  const filtered = filter === "all" ? items : items.filter((i) => i.type === filter);

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold tracking-[-0.3px] text-deep-slate">Bills &amp; Cards</h1>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-green text-on-emerald-green text-[13px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add New
        </button>
      </header>

      {/* Summary Banner */}
      <div className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-center justify-between">
        <div>
          <p className="text-[12px] text-slate-muted">Total Upcoming Unpaid</p>
          <p className="text-[20px] font-bold text-deep-slate tabular-nums">
            ₹{unpaidTotal.toLocaleString("en-IN")}
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-tint text-amber-alert text-[12px] font-semibold tabular-nums">
          {unpaid.length} unpaid
        </span>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["credit_card", "Credit Cards"],
            ["bill", "Bills"],
            ["subscription", "Subscriptions"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilter(val)}
            className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap border transition-colors ${
              filter === val
                ? "bg-deep-slate text-crisp-white border-deep-slate"
                : "bg-crisp-white text-slate-muted border-slate-border"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* List */}
      <section className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="p-6 rounded-2xl bg-crisp-white border border-slate-border text-center text-[13px] text-slate-muted">
            No cards, bills, or subscriptions added yet.
          </div>
        ) : (
          filtered.map((item) => {
            const isCard = item.type === "credit_card";
            const stats = isCard ? getCardStats(item) : null;

            return (
              <article
                key={item.id}
                className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div
                    className={`flex items-center gap-3 min-w-0 ${isCard ? "cursor-pointer flex-1" : ""}`}
                    onClick={() => isCard && setSelectedCard(item)}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        item.is_paid_current
                          ? "bg-emerald-tint text-emerald-deep"
                          : "bg-amber-tint text-amber-alert"
                      }`}
                    >
                      {item.is_paid_current ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <CreditCard className="w-5 h-5" />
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
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => togglePaid(item)}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                        item.is_paid_current
                          ? "bg-emerald-tint text-emerald-deep"
                          : "bg-slate-track text-deep-slate hover:bg-emerald-green hover:text-on-emerald-green"
                      }`}
                    >
                      {item.is_paid_current ? "Paid" : "Mark Paid"}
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
                </div>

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
                      </span>
                      <span className={stats.utilPct > 30 ? "text-amber-alert font-semibold" : "text-emerald-deep font-medium"}>
                        Left: ₹{stats.remaining?.toLocaleString("en-IN")} ({stats.utilPct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-track overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          stats.utilPct > 70
                            ? "bg-error"
                            : stats.utilPct > 30
                              ? "bg-amber-alert"
                              : "bg-emerald-green"
                        }`}
                        style={{ width: `${stats.utilPct}%` }}
                      />
                    </div>
                  </button>
                )}
              </article>
            );
          })
        )}
      </section>

      <p className="text-center text-[11px] text-slate-muted">
        Only card nicknames &amp; due dates are stored—never card numbers or CVVs.
      </p>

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
                    ₹{stats.remaining?.toLocaleString("en-IN")} <span className="text-[13px] font-normal text-slate-subtle">available</span>
                  </p>
                  {stats.utilPct > 30 && (
                    <p className="text-[11px] text-amber-tint">
                      Heads up: Crossing 30% utilization can temporarily dip your CIBIL score.
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <h3 className="text-[13px] font-semibold text-deep-slate">Current Cycle Transactions</h3>
                {stats.txnsInCycle.length === 0 ? (
                  <p className="text-[12px] text-slate-muted p-3 rounded-xl bg-soft-off-white">
                    No expenses tagged to this card yet. Log one via Expenses → Paid via, or Telegram (e.g. &quot;450 coffee on {selectedCard.name}&quot;).
                  </p>
                ) : (
                  stats.txnsInCycle.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl bg-soft-off-white border border-slate-border flex items-center justify-between text-[13px]"
                    >
                      <div>
                        <p className="font-medium text-deep-slate">{t.note || t.category}</p>
                        <p className="text-[11px] text-slate-muted">{t.occurred_at.slice(0, 10)}</p>
                      </div>
                      <span className="font-semibold text-deep-slate tabular-nums">
                        ₹{Number(t.amount).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <button
                type="button"
                onClick={() => togglePaid(selectedCard)}
                className="w-full min-h-12 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors"
              >
                {selectedCard.is_paid_current ? "Marked Paid (Tap to Undo)" : "Pay Card Bill"}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] max-h-[90vh] overflow-y-auto bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-deep-slate">Add Card / Bill / Sub</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Type</span>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as "credit_card" | "bill" | "subscription")}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                >
                  <option value="credit_card">Credit Card</option>
                  <option value="bill">Bill (Rent, WiFi, Electricity)</option>
                  <option value="subscription">Subscription (Netflix, Spotify)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., HDFC Millennia or Netflix"
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                />
              </label>
              {type === "credit_card" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] font-medium text-slate-muted">Total Limit (₹)</span>
                      <input
                        type="number"
                        min="0"
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                        placeholder="e.g., 200000"
                        className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] font-medium text-slate-muted">Last 4 Digits</span>
                      <input
                        type="text"
                        maxLength={4}
                        pattern="[0-9]{4}"
                        value={last4}
                        onChange={(e) => setLast4(e.target.value)}
                        placeholder="e.g., 4821"
                        className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                      />
                    </label>
                  </div>
                </>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">
                    {type === "credit_card" ? "Current Bill (₹)" : "Amount (₹)"}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={type === "credit_card" ? "e.g., 0" : "e.g., 1500"}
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
              {type === "credit_card" && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Statement / Billing Day (1–31)</span>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={billingDay}
                    onChange={(e) => setBillingDay(e.target.value)}
                    placeholder="e.g., 15"
                    className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px]"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Billing Cycle</span>
                <select
                  value={cycle}
                  onChange={(e) => setCycle(e.target.value as "monthly" | "yearly" | "one_time")}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                  <option value="one_time">One Time</option>
                </select>
              </label>
              <button
                type="submit"
                className="w-full min-h-12 mt-1 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors"
              >
                Save
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
