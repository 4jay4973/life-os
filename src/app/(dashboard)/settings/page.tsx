"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bot, Download, Trash2, LogOut, CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function SettingsPage() {
  const router = useRouter();
  const [telegramLinked, setTelegramLinked] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [digestHour, setDigestHour] = useState(8);
  const [monthlyBudget, setMonthlyBudget] = useState("40000");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profile } = await supabase
          .from("profiles")
          .select("telegram_chat_id, timezone, digest_hour, monthly_budget")
          .eq("id", user.id)
          .single();

        if (profile) {
          setTelegramLinked(Boolean(profile.telegram_chat_id));
          setTimezone(profile.timezone ?? "Asia/Kolkata");
          setDigestHour(profile.digest_hour ?? 8);
          setMonthlyBudget(String(profile.monthly_budget ?? 40000));
        }
      } catch {
        // ignore
      }
    }
    load();
  }, []);

  async function handleGenerateCode() {
    setStatusMsg(null);
    const res = await fetch("/api/bot-link", { method: "POST" });
    const data = await res.json();
    if (res.ok && data.code) {
      setLinkCode(data.code);
    } else {
      setStatusMsg(data.error ?? "Could not generate code.");
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const budgetNum = Math.max(0, Number.parseFloat(monthlyBudget) || 0);
    const { error } = await supabase
      .from("profiles")
      .update({
        timezone,
        digest_hour: digestHour,
        monthly_budget: budgetNum,
      })
      .eq("id", user.id);

    setStatusMsg(error ? "Could not save preferences." : "Preferences saved.");
  }

  async function handleDeleteAccount() {
    const confirmed = window.confirm(
      "This will permanently delete your LifeOS account and all expenses, bills, and events. Continue?"
    );
    if (!confirmed) return;

    const res = await fetch("/api/account", { method: "DELETE" });
    if (res.ok) {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
    } else {
      setStatusMsg("Could not delete account right now.");
    }
  }

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <>
      <header className="flex items-center gap-3">
        <Link
          href="/"
          aria-label="Back to Home"
          className="w-10 h-10 rounded-full bg-crisp-white border border-slate-border inline-flex items-center justify-center text-deep-slate hover:bg-slate-track"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-[20px] font-bold text-deep-slate">Settings &amp; Privacy</h1>
      </header>

      {/* Bot Assistant */}
      <section className="flex flex-col gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-slate-muted px-1">
          Bot Assistant
        </h2>
        <div className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Bot className="w-5 h-5 text-emerald-deep" />
              <span className="text-[14px] font-semibold text-deep-slate">Telegram Bot</span>
            </div>
            {telegramLinked ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-tint text-emerald-deep text-[12px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Connected
              </span>
            ) : (
              <button
                type="button"
                onClick={handleGenerateCode}
                className="px-3 py-1.5 rounded-full bg-emerald-green text-on-emerald-green text-[12px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors"
              >
                Connect Telegram
              </button>
            )}
          </div>

          {linkCode && (
            <div className="p-3 rounded-xl bg-soft-off-white border border-slate-border text-[13px] text-deep-slate">
              Send this to your LifeOS Telegram bot within 5 minutes:
              <p className="mt-1 font-mono text-[16px] font-bold text-emerald-deep">/start {linkCode}</p>
            </div>
          )}

          <div className="pt-2 border-t border-slate-border flex items-center justify-between">
            <div>
              <p className="text-[14px] font-medium text-deep-slate">WhatsApp Assistant</p>
              <p className="text-[12px] text-slate-muted">Daily briefings &amp; voice capture</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-slate-track text-slate-muted text-[11px] font-semibold">
              Pro (Coming Soon)
            </span>
          </div>
        </div>
      </section>

      {/* Daily Briefing & Budget Preferences */}
      <section className="flex flex-col gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-slate-muted px-1">
          Daily Briefing &amp; Budget
        </h2>
        <form
          onSubmit={handleSavePreferences}
          className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex flex-col gap-3"
        >
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-slate-muted">Monthly Budget Target (₹)</span>
            <input
              type="number"
              min="0"
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(e.target.value)}
              className="w-full min-h-11 px-3 rounded-xl border border-slate-border text-[14px]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-slate-muted">Digest Hour</span>
              <select
                value={digestHour}
                onChange={(e) => setDigestHour(Number(e.target.value))}
                className="w-full min-h-11 px-3 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-slate-muted">Timezone</span>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full min-h-11 px-3 rounded-xl border border-slate-border text-[14px]"
              />
            </label>
          </div>
          <button
            type="submit"
            className="w-full min-h-11 rounded-xl bg-deep-slate text-crisp-white text-[14px] font-semibold hover:opacity-90"
          >
            Save Preferences
          </button>
          {statusMsg && <p className="text-[12px] text-emerald-deep font-medium">{statusMsg}</p>}
        </form>
      </section>

      {/* DPDP Data & Privacy */}
      <section className="flex flex-col gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-slate-muted px-1">
          Your Data &amp; Privacy (DPDP)
        </h2>
        <div className="rounded-2xl bg-crisp-white border border-slate-border divide-y divide-slate-border">
          <a
            href="/api/account"
            className="p-4 flex items-center justify-between text-[14px] font-medium text-deep-slate hover:bg-slate-track rounded-t-2xl"
          >
            <span>Export My Data (JSON)</span>
            <Download className="w-4 h-4 text-slate-muted" />
          </a>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full p-4 flex items-center justify-between text-[14px] font-medium text-deep-slate hover:bg-slate-track"
          >
            <span>Sign Out</span>
            <LogOut className="w-4 h-4 text-slate-muted" />
          </button>
          <button
            type="button"
            onClick={handleDeleteAccount}
            className="w-full p-4 flex items-center justify-between text-[14px] font-semibold text-error hover:bg-error-tint rounded-b-2xl"
          >
            <span>Delete My Account &amp; All Data</span>
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </section>

      <p className="text-center text-[11px] text-slate-muted">
        LifeOS v1.0 • End-to-end TLS &amp; Row-Level Security
      </p>
    </>
  );
}
