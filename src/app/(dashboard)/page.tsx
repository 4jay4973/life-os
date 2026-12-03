"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Settings, Sparkles, Wallet, CreditCard, Cake, CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getLocalTodayIso, type RecurrenceCycle } from "@/lib/recurrence";
import { recordObligationPayment, type PayableObligation } from "@/lib/payments";

type Obligation = PayableObligation & {
  last4: string | null;
  type: "credit_card" | "bill" | "subscription" | "emi" | "upi_mandate" | "insurance" | "other";
  cycle: RecurrenceCycle;
};

type EventItem = {
  id: string;
  title: string;
  event_date: string;
  notes: string;
  type: string;
};

export default function HomeBriefingPage() {
  const [quickText, setQuickText] = useState("");
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [displayName, setDisplayName] = useState("there");
  const [todayFormatted, setTodayFormatted] = useState("Today");
  const [monthlyBudget, setMonthlyBudget] = useState(40000);
  const [spentMonth, setSpentMonth] = useState(0);
  const [upcomingBills, setUpcomingBills] = useState<Obligation[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<EventItem[]>([]);
  const [payingId, setPayingId] = useState<string | null>(null);

  const loadBriefing = useCallback(async () => {
    setTodayFormatted(
      new Intl.DateTimeFormat("en-IN", {
        weekday: "long",
        month: "short",
        day: "numeric",
      }).format(new Date())
    );
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const todayIso = getLocalTodayIso();
      const monthStart = `${todayIso.slice(0, 7)}-01T00:00:00Z`;
      const threeDaysLater = getLocalTodayIso(new Date(Date.now() + 3 * 86_400_000));
      const sevenDaysLater = getLocalTodayIso(new Date(Date.now() + 7 * 86_400_000));

      const [{ data: profile }, { data: txns }, { data: bills }, { data: events }] = await Promise.all([
        supabase.from("profiles").select("display_name, monthly_budget").eq("id", user.id).single(),
        supabase
          .from("transactions")
          .select("amount, entry_type")
          .eq("user_id", user.id)
          .gte("occurred_at", monthStart),
        supabase
          .from("obligations")
          .select("id, name, category, last4, amount, cycle, due_day, end_date, next_due_date, type, payment_method, credit_card_id, status, total_installments, paid_installments, is_paid_current")
          .eq("user_id", user.id)
          .eq("status", "active")
          .eq("is_paid_current", false)
          .gt("amount", 0)
          .lte("next_due_date", threeDaysLater)
          .order("next_due_date", { ascending: true }),
        supabase
          .from("events")
          .select("id, title, event_date, notes, type")
          .eq("user_id", user.id)
          .gte("event_date", todayIso)
          .lte("event_date", sevenDaysLater)
          .order("event_date", { ascending: true }),
      ]);

      if (profile?.display_name) setDisplayName(profile.display_name);
      if (profile?.monthly_budget != null) setMonthlyBudget(Number(profile.monthly_budget));
      setSpentMonth(
        Math.max(
          0,
          (txns ?? []).reduce((sum, t) => {
            if (t.entry_type === "card_settlement") return sum;
            if (t.entry_type === "refund") return sum - Number(t.amount);
            return sum + Number(t.amount);
          }, 0)
        )
      );
      setUpcomingBills((bills ?? []) as Obligation[]);
      setUpcomingEvents((events ?? []) as EventItem[]);
    } catch {
      // Unconfigured env fallback
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadBriefing();
    });
    return () => {
      active = false;
    };
  }, [loadBriefing]);

  async function handleQuickCapture(e: React.FormEvent) {
    e.preventDefault();
    if (!quickText.trim() || submitting) return;
    setSubmitting(true);
    setQuickFeedback(null);

    try {
      const res = await fetch("/api/quick-capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: quickText }),
      });
      const data = await res.json();
      setQuickFeedback(data.reply ?? data.error ?? "Done");
      if (res.ok) {
        setQuickText("");
        loadBriefing();
      }
    } catch {
      setQuickFeedback("Could not process right now.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMarkPaid(id: string) {
    if (payingId) return;
    const bill = upcomingBills.find((b) => b.id === id);
    if (!bill) return;

    setPayingId(id);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      await recordObligationPayment({
        supabase,
        userId: user.id,
        item: bill,
        actualAmount: Number(bill.amount),
        paidDate: getLocalTodayIso(),
      });

      setUpcomingBills((prev) => prev.filter((b) => b.id !== id));
      loadBriefing();
    } catch {
      // ignore
    } finally {
      setPayingId(null);
    }
  }

  const reservedBills = upcomingBills.reduce((sum, b) => sum + Number(b.amount), 0);
  const safeToSpend = Math.max(0, monthlyBudget - spentMonth - reservedBills);
  const remainingPct = monthlyBudget > 0 ? Math.min(100, Math.round((safeToSpend / monthlyBudget) * 100)) : 0;

  return (
    <>
      {/* Top Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-[12px] font-medium text-slate-muted">{todayFormatted}</p>
          <h1 className="text-[22px] leading-[28px] font-bold tracking-[-0.3px] text-deep-slate">
            Good morning, {displayName}
          </h1>
        </div>
        <Link
          href="/settings"
          aria-label="Settings"
          className="w-10 h-10 rounded-full bg-crisp-white border border-slate-border text-slate-muted inline-flex items-center justify-center shrink-0 hover:text-deep-slate hover:bg-slate-track transition-colors"
        >
          <Settings className="w-5 h-5" />
        </Link>
      </header>

      {/* Quick-Capture Bar */}
      <form onSubmit={handleQuickCapture} className="w-full">
        <div className="relative flex items-center w-full rounded-full bg-crisp-white border border-slate-border shadow-[0_2px_12px_-2px_rgba(15,23,42,0.04)] focus-within:border-emerald-green focus-within:ring-2 focus-within:ring-emerald-tint">
          <input
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="Log anything: '450 coffee' or 'Mom bday 14 Nov'"
            className="w-full min-h-12 pl-4 pr-12 py-3 rounded-full bg-transparent border-0 text-[13px] text-deep-slate placeholder:text-slate-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            aria-label="Log quick capture"
            className="w-9 h-9 rounded-full bg-emerald-green text-on-emerald-green absolute right-1.5 inline-flex items-center justify-center hover:bg-emerald-deep hover:text-crisp-white transition-colors"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        </div>
        {quickFeedback && (
          <p className="pt-2 px-3 text-[12px] font-medium text-emerald-deep whitespace-pre-line">
            {quickFeedback}
          </p>
        )}
      </form>

      <main className="flex flex-col gap-6">
        {/* Hero Card */}
        <article className="w-full p-6 rounded-2xl bg-deep-slate text-crisp-white shadow-[0_8px_24px_-4px_rgba(15,23,42,0.16)] flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-slate-subtle">Safe to Spend This Month</span>
            <span className="w-8 h-8 rounded-xl bg-crisp-white/10 inline-flex items-center justify-center">
              <Wallet className="w-4 h-4 text-emerald-green" />
            </span>
          </div>

          <p className="text-[28px] leading-[34px] font-bold tracking-[-0.5px] tabular-nums">
            ₹{safeToSpend.toLocaleString("en-IN")}
          </p>

          <div className="flex flex-col gap-2">
            <div className="w-full h-2 rounded-full bg-crisp-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-green transition-all"
                style={{ width: `${remainingPct}%` }}
              />
            </div>
            <p className="text-[13px] text-slate-subtle tabular-nums">
              ₹{reservedBills.toLocaleString("en-IN")} reserved for upcoming bills
            </p>
          </div>
        </article>

        {/* Due in Next 3 Days */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-deep-slate">Due in Next 3 Days</h2>
            {upcomingBills.length > 0 && (
              <span className="text-[12px] font-medium px-2.5 py-1 rounded-full bg-error-tint text-error tabular-nums">
                {upcomingBills.length} urgent
              </span>
            )}
          </div>

          {upcomingBills.length === 0 ? (
            <div className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-center gap-3 text-[13px] text-slate-muted">
              <CheckCircle2 className="w-5 h-5 text-emerald-green shrink-0" />
              <span>No urgent bills or renewals in the next 3 days.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {upcomingBills.map((bill) => (
                <article
                  key={bill.id}
                  className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-error-tint text-error flex items-center justify-center shrink-0">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[13px] font-semibold text-deep-slate truncate">
                        {bill.name} {bill.last4 ? `••${bill.last4}` : ""}
                      </h3>
                      <p className="text-[12px] text-amber-alert tabular-nums">
                        ₹{Number(bill.amount).toLocaleString("en-IN")} • due {bill.next_due_date}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMarkPaid(bill.id)}
                    className="px-3 py-1.5 rounded-full bg-emerald-tint text-emerald-deep text-[12px] font-semibold hover:bg-emerald-green hover:text-on-emerald-green transition-colors shrink-0"
                  >
                    Mark Paid
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming This Week */}
        <section className="flex flex-col gap-3">
          <h2 className="text-[16px] font-semibold text-deep-slate">Upcoming This Week</h2>
          {upcomingEvents.length === 0 ? (
            <div className="p-4 rounded-2xl bg-crisp-white border border-slate-border text-[13px] text-slate-muted">
              No birthdays or document expiries in the next 7 days.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {upcomingEvents.map((ev) => (
                <article
                  key={ev.id}
                  className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex items-start gap-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-tint text-amber-alert flex items-center justify-center shrink-0">
                    <Cake className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-[14px] font-semibold text-deep-slate">{ev.title}</h3>
                    <p className="text-[12px] text-slate-muted">{ev.event_date}</p>
                    {ev.notes && <p className="text-[12px] text-emerald-deep mt-1">{ev.notes}</p>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
