"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Plus, Search, Trash2, Pencil, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES } from "@/lib/validation";
import { getLocalTodayIso } from "@/lib/recurrence";

type Transaction = {
  id: string;
  obligation_id: string | null;
  credit_card_id: string | null;
  entry_type: "expense" | "card_settlement" | "refund";
  amount: number;
  category: string;
  note: string;
  source: string;
  occurred_at: string;
};

type CardOption = {
  id: string;
  name: string;
  last4: string | null;
};

export default function ExpensesPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cards, setCards] = useState<CardOption[]>([]);
  const [budget, setBudget] = useState(40000);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Food");
  const [note, setNote] = useState("");
  const [payMethod, setPayMethod] = useState<"cash_upi" | "credit_card">("cash_upi");
  const [creditCardId, setCreditCardId] = useState("");
  const [entryType, setEntryType] = useState<"expense" | "refund">("expense");

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const monthStart = `${getLocalTodayIso().slice(0, 7)}-01T00:00:00Z`;
      const [{ data: profile }, { data: txns }, { data: cardRows }] = await Promise.all([
        supabase.from("profiles").select("monthly_budget").eq("id", user.id).single(),
        supabase
          .from("transactions")
          .select("id, obligation_id, credit_card_id, entry_type, amount, category, note, source, occurred_at")
          .eq("user_id", user.id)
          .gte("occurred_at", monthStart)
          .order("occurred_at", { ascending: false }),
        supabase
          .from("obligations")
          .select("id, name, last4")
          .eq("user_id", user.id)
          .eq("type", "credit_card")
          .order("name", { ascending: true }),
      ]);

      if (profile?.monthly_budget != null) setBudget(Number(profile.monthly_budget));
      setTransactions((txns ?? []) as Transaction[]);
      setCards((cardRows ?? []) as CardOption[]);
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
    setAmount("");
    setCategory("Food");
    setNote("");
    setPayMethod("cash_upi");
    setCreditCardId("");
    setEntryType("expense");
    setShowAdd(true);
  }

  function openEditModal(t: Transaction) {
    setEditingId(t.id);
    setAmount(String(t.amount));
    setCategory((CATEGORIES.includes(t.category as (typeof CATEGORIES)[number]) ? t.category : "Other") as (typeof CATEGORIES)[number]);
    setNote(t.note);
    const cardId = t.credit_card_id ?? (cards.some((c) => c.id === t.obligation_id) ? t.obligation_id : "");
    setPayMethod(cardId ? "credit_card" : "cash_upi");
    setCreditCardId(cardId ?? "");
    setEntryType(t.entry_type === "refund" ? "refund" : "expense");
    setShowAdd(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const num = Number.parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) return;
    if (payMethod === "credit_card" && !creditCardId) return;

    setSaving(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const selectedCard = payMethod === "credit_card" ? creditCardId || null : null;
      const payload = {
        credit_card_id: selectedCard,
        entry_type: entryType,
        amount: num,
        category,
        note: note.trim() || category,
      };

      const { error } = editingId
        ? await supabase.from("transactions").update(payload).eq("id", editingId)
        : await supabase.from("transactions").insert({
            ...payload,
            user_id: user.id,
            source: "web",
          });

      if (!error) {
        setEditingId(null);
        setAmount("");
        setNote("");
        setPayMethod("cash_upi");
        setCreditCardId("");
        setEntryType("expense");
        setShowAdd(false);
        loadData();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const supabase = createClient();
    await supabase.from("transactions").delete().eq("id", id);
    setTransactions((prev) => prev.filter((t) => t.id !== id));
  }

  // Exclude credit card bill settlements to prevent double-counting
  const visibleTransactions = transactions.filter((t) => t.entry_type !== "card_settlement");
  const totalSpent = Math.max(
    0,
    visibleTransactions.reduce(
      (sum, t) => (t.entry_type === "refund" ? sum - Number(t.amount) : sum + Number(t.amount)),
      0
    )
  );
  const pct = budget > 0 ? Math.min(100, Math.round((totalSpent / budget) * 100)) : 0;
  const remaining = Math.max(0, budget - totalSpent);

  const filtered = visibleTransactions.filter((t) => {
    const matchCat = selectedCategory === "All" || t.category === selectedCategory;
    const q = search.trim().toLowerCase();
    const matchSearch = !q || t.note.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold tracking-[-0.3px] text-deep-slate">Expenses</h1>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-green text-on-emerald-green text-[13px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add
        </button>
      </header>

      {/* Monthly Budget Card */}
      <section className="p-5 rounded-2xl bg-crisp-white border border-slate-border shadow-[0_4px_20px_-2px_rgba(15,23,42,0.04)] flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[14px] font-semibold text-deep-slate tabular-nums">
            ₹{totalSpent.toLocaleString("en-IN")} spent
          </p>
          <p className="text-[12px] text-slate-muted tabular-nums">
            of ₹{budget.toLocaleString("en-IN")} budget
          </p>
        </div>
        <div className="w-full h-2.5 rounded-full bg-slate-track overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              pct >= 90 ? "bg-error" : "bg-emerald-green"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="text-[12px] text-emerald-deep font-medium tabular-nums">
          ₹{remaining.toLocaleString("en-IN")} remaining ({pct}% used)
        </p>
      </section>

      {/* Category Chips */}
      <div className="flex flex-wrap gap-2">
        {["All", ...CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap border transition-colors ${
              selectedCategory === cat
                ? "bg-deep-slate text-crisp-white border-deep-slate"
                : "bg-crisp-white text-slate-muted border-slate-border hover:text-deep-slate"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-muted absolute left-3.5" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search expenses or notes..."
          className="w-full min-h-11 pl-10 pr-4 py-2 rounded-xl bg-crisp-white border border-slate-border text-[13px] text-deep-slate placeholder:text-slate-muted focus:outline-none focus:border-emerald-green"
        />
      </div>

      {/* Transaction List */}
      <section className="flex flex-col gap-2.5">
        {filtered.length === 0 ? (
          <div className="p-6 rounded-2xl bg-crisp-white border border-slate-border text-center text-[13px] text-slate-muted">
            No expenses found this month. Tap <strong>+ Add</strong> or use Quick Capture on Home.
          </div>
        ) : (
          filtered.map((t) => (
            <article
              key={t.id}
              className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-deep-slate truncate">{t.note || t.category}</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className="px-2 py-0.5 rounded-md bg-slate-track text-[11px] font-medium text-slate-muted">
                    {t.category}
                  </span>
                  {(() => {
                    const cardId = t.credit_card_id ?? t.obligation_id;
                    const card = cardId ? cards.find((c) => c.id === cardId) : null;
                    return card ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-tint text-[11px] font-semibold text-emerald-deep">
                        💳 {card.name}{card.last4 ? ` ••${card.last4}` : ""}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-soft-off-white border border-slate-border text-[11px] font-medium text-slate-muted">
                        💵 Cash / UPI
                      </span>
                    );
                  })()}
                  {t.entry_type === "refund" && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-tint text-[11px] font-semibold text-emerald-deep">
                      Refund
                    </span>
                  )}
                  <span className="text-[11px] text-slate-muted">via {t.source}</span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span
                  className={`text-[14px] font-bold tabular-nums mr-1 ${
                    t.entry_type === "refund" ? "text-emerald-deep" : "text-deep-slate"
                  }`}
                >
                  {t.entry_type === "refund" ? "+" : "-"}₹{Number(t.amount).toLocaleString("en-IN")}
                </span>
                <button
                  type="button"
                  onClick={() => openEditModal(t)}
                  aria-label="Edit expense"
                  className="p-1.5 rounded-lg text-slate-muted hover:text-deep-slate hover:bg-slate-track transition-colors"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(t.id)}
                  aria-label="Delete expense"
                  className="p-1.5 rounded-lg text-slate-muted hover:text-error hover:bg-error-tint transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </article>
          ))
        )}
      </section>

      {/* Add / Edit Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-deep-slate">
                {editingId ? "Edit Expense" : "Add Expense"}
              </h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Amount (₹)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g., 450"
                    className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[15px] focus:outline-none focus:border-emerald-green"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Type</span>
                  <select
                    value={entryType}
                    onChange={(e) => setEntryType(e.target.value as "expense" | "refund")}
                    className="w-full min-h-11 px-3 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                  >
                    <option value="expense">Expense</option>
                    <option value="refund">Refund</option>
                  </select>
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Payment Method</span>
                <select
                  value={payMethod}
                  onChange={(e) => {
                    const next = e.target.value as "cash_upi" | "credit_card";
                    setPayMethod(next);
                    if (next === "credit_card" && !creditCardId && cards.length > 0) {
                      setCreditCardId(cards[0].id);
                    }
                  }}
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                >
                  <option value="cash_upi">Cash / UPI</option>
                  <option value="credit_card">Credit Card</option>
                </select>
              </label>
              {payMethod === "credit_card" && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-slate-muted">Select Credit Card</span>
                  {cards.length === 0 ? (
                    <div className="p-3 rounded-xl bg-amber-tint text-amber-alert text-[12px] flex items-center justify-between">
                      <span>No credit cards saved yet.</span>
                      <Link href="/bills" className="font-semibold underline">
                        Add Card →
                      </Link>
                    </div>
                  ) : (
                    <select
                      required
                      value={creditCardId}
                      onChange={(e) => setCreditCardId(e.target.value)}
                      className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
                    >
                      <option value="">Choose a card...</option>
                      {cards.map((c) => (
                        <option key={c.id} value={c.id}>
                          💳 {c.name} {c.last4 ? `••${c.last4}` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-slate-muted">Note</span>
                <input
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g., Coffee with Sam"
                  className="w-full min-h-11 px-4 rounded-xl border border-slate-border text-[14px] focus:outline-none focus:border-emerald-green"
                />
              </label>
              <button
                type="submit"
                disabled={saving || (payMethod === "credit_card" && cards.length === 0)}
                className="w-full min-h-12 mt-1 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors disabled:opacity-60"
              >
                {saving ? "Saving..." : editingId ? "Update Expense" : "Save Expense"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
