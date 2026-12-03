"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, CreditCard, CheckCircle2, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Obligation = {
  id: string;
  type: "credit_card" | "bill" | "subscription";
  name: string;
  last4: string | null;
  amount: number;
  cycle: "monthly" | "yearly" | "one_time";
  due_day: number;
  next_due_date: string;
  is_paid_current: boolean;
};

export default function BillsPage() {
  const [items, setItems] = useState<Obligation[]>([]);
  const [filter, setFilter] = useState<"all" | "credit_card" | "bill" | "subscription">("all");
  const [showAdd, setShowAdd] = useState(false);

  const [type, setType] = useState<"credit_card" | "bill" | "subscription">("credit_card");
  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("5");
  const [cycle, setCycle] = useState<"monthly" | "yearly" | "one_time">("monthly");

  const loadBills = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from("obligations")
        .select("*")
        .eq("user_id", user.id)
        .order("next_due_date", { ascending: true });

      setItems((data ?? []) as Obligation[]);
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

    const { error } = await supabase.from("obligations").insert({
      user_id: user.id,
      type,
      name: name.trim(),
      last4: cleanLast4,
      amount: numAmount,
      cycle,
      due_day: day,
      next_due_date: nextDueDate,
    });

    if (!error) {
      setName("");
      setLast4("");
      setAmount("");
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

    if (markingPaid && Number(item.amount) > 0) {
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
  }

  async function handleDelete(id: string) {
    const supabase = createClient();
    await supabase.from("obligations").delete().eq("id", id);
    setItems((prev) => prev.filter((i) => i.id !== id));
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
          filtered.map((item) => (
            <article
              key={item.id}
              className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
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
                  <h3 className="text-[14px] font-semibold text-deep-slate truncate">
                    {item.name} {item.last4 ? `••${item.last4}` : ""}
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
            </article>
          ))
        )}
      </section>

      <p className="text-center text-[11px] text-slate-muted">
        Only card nicknames &amp; due dates are stored—never card numbers or CVVs.
      </p>

      {/* Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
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
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Last 4 Digits (Optional)</span>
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
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Amount (₹)</span>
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
