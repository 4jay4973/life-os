"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, Cake, FileWarning, CheckSquare, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type EventItem = {
  id: string;
  type: "birthday" | "task" | "expiry";
  title: string;
  event_date: string;
  repeat_yearly: boolean;
  notes: string;
};

export default function EventsPage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [filter, setFilter] = useState<"all" | "birthday" | "expiry" | "task">("all");
  const [showAdd, setShowAdd] = useState(false);

  const [type, setType] = useState<"birthday" | "expiry" | "task">("birthday");
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadEvents = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from("events")
        .select("*")
        .eq("user_id", user.id)
        .order("event_date", { ascending: true });

      setEvents((data ?? []) as EventItem[]);
    } catch {
      // Unconfigured fallback
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadEvents();
    });
    return () => {
      active = false;
    };
  }, [loadEvents]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !eventDate || saving) return;

    setSaving(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase.from("events").insert({
        user_id: user.id,
        type,
        title: title.trim(),
        event_date: eventDate,
        repeat_yearly: type === "birthday",
        notes: notes.trim(),
      });

      if (!error) {
        setTitle("");
        setEventDate("");
        setNotes("");
        setShowAdd(false);
        loadEvents();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const supabase = createClient();
    await supabase.from("events").delete().eq("id", id);
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
  }

  const filtered = filter === "all" ? events : events.filter((ev) => ev.type === filter);

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold tracking-[-0.3px] text-deep-slate">Important Dates</h1>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-green text-on-emerald-green text-[13px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Event
        </button>
      </header>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["birthday", "Birthdays"],
            ["expiry", "Doc Expiries"],
            ["task", "Tasks"],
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

      {/* Event Cards */}
      <section className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="p-6 rounded-2xl bg-crisp-white border border-slate-border text-center text-[13px] text-slate-muted">
            No birthdays, expiries, or reminders yet.
          </div>
        ) : (
          filtered.map((ev) => (
            <article
              key={ev.id}
              className="p-4 rounded-2xl bg-crisp-white border border-slate-border flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      ev.type === "birthday"
                        ? "bg-amber-tint text-amber-alert"
                        : ev.type === "expiry"
                          ? "bg-error-tint text-error"
                          : "bg-emerald-tint text-emerald-deep"
                    }`}
                  >
                    {ev.type === "birthday" ? (
                      <Cake className="w-5 h-5" />
                    ) : ev.type === "expiry" ? (
                      <FileWarning className="w-5 h-5" />
                    ) : (
                      <CheckSquare className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-semibold text-deep-slate truncate">{ev.title}</h3>
                    <p className="text-[12px] text-slate-muted">{ev.event_date}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(ev.id)}
                  aria-label="Delete event"
                  className="p-1.5 rounded-lg text-slate-muted hover:text-error hover:bg-error-tint"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {ev.notes && (
                <p className="p-2.5 rounded-xl bg-soft-off-white border border-slate-border text-[12px] text-slate-muted">
                  {ev.notes}
                </p>
              )}
            </article>
          ))
        )}
      </section>

      {/* Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-deep-slate/40 z-50 flex items-end justify-center">
          <div className="w-full max-w-[390px] bg-crisp-white rounded-t-3xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-deep-slate">Add Important Date</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="flex flex-col gap-3">
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "birthday" | "expiry" | "task")}
                className="w-full min-h-12 px-4 rounded-xl border border-slate-border text-[14px] bg-crisp-white"
              >
                <option value="birthday">Birthday / Anniversary</option>
                <option value="expiry">Document / Policy Expiry</option>
                <option value="task">Task / Reminder</option>
              </select>
              <input
                type="text"
                required
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (e.g., Rahul's Birthday or Car Insurance)"
                className="w-full min-h-12 px-4 rounded-xl border border-slate-border text-[14px]"
              />
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full min-h-12 px-4 rounded-xl border border-slate-border text-[14px]"
              />
              <textarea
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Gift ideas or policy details (optional)"
                className="w-full p-3 rounded-xl border border-slate-border text-[14px]"
              />
              <button
                type="submit"
                className="w-full min-h-12 rounded-2xl bg-emerald-green text-on-emerald-green font-semibold text-[15px] hover:bg-emerald-deep hover:text-crisp-white transition-colors"
              >
                Save Event
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
