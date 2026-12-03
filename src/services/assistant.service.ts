import type { SupabaseClient } from "@supabase/supabase-js";
import { parseNaturalLanguage } from "@/lib/ai/parser";

function computeNextDueDate(dueDay: number): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, dueDay), daysInMonth);
  const candidate = new Date(Date.UTC(year, month, clampedDay));
  return candidate.toISOString().slice(0, 10);
}

export async function processAssistantCommand(
  supabase: SupabaseClient,
  userId: string,
  text: string,
  source: "web" | "telegram" | "whatsapp"
): Promise<{ reply: string; action: string }> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const parsed = await parseNaturalLanguage(text, todayIso);

  if (parsed.intent === "log_expense") {
    let matchedCard: { id: string; name: string } | null = null;
    if (parsed.card_hint) {
      const { data: cards } = await supabase
        .from("obligations")
        .select("id, name")
        .eq("user_id", userId)
        .eq("type", "credit_card")
        .ilike("name", `%${parsed.card_hint}%`)
        .limit(1);
      if (cards && cards.length > 0) {
        matchedCard = cards[0];
      }
    }

    const { error } = await supabase.from("transactions").insert({
      user_id: userId,
      obligation_id: matchedCard?.id ?? null,
      credit_card_id: matchedCard?.id ?? null,
      entry_type: "expense",
      amount: parsed.amount,
      category: parsed.category,
      note: parsed.note,
      source,
    });
    if (error) {
      return { reply: "Could not save expense. Please try again.", action: "error" };
    }
    const viaCard = matchedCard ? ` on ${matchedCard.name}` : "";
    return {
      reply: `Logged ₹${parsed.amount.toLocaleString("en-IN")} under ${parsed.category} (${parsed.note})${viaCard}.`,
      action: "log_expense",
    };
  }

  if (parsed.intent === "add_event") {
    const { error } = await supabase.from("events").insert({
      user_id: userId,
      type: parsed.event_type,
      title: parsed.title,
      event_date: parsed.event_date,
      repeat_yearly: parsed.repeat_yearly,
      notes: parsed.notes,
    });
    if (error) {
      return { reply: "Could not save event. Please try again.", action: "error" };
    }
    return {
      reply: `Saved ${parsed.event_type}: "${parsed.title}" on ${parsed.event_date}.`,
      action: "add_event",
    };
  }

  if (parsed.intent === "add_obligation") {
    const nextDueDate = computeNextDueDate(parsed.due_day);
    const { data: created, error } = await supabase
      .from("obligations")
      .insert({
        user_id: userId,
        type: parsed.obligation_type,
        name: parsed.name,
        amount: parsed.amount,
        cycle: parsed.cycle,
        due_day: parsed.due_day,
        next_due_date: nextDueDate,
        status: "active",
      })
      .select("id")
      .single();
    if (error || !created) {
      return { reply: "Could not save recurring payment. Please try again.", action: "error" };
    }
    await supabase.from("obligation_occurrences").upsert(
      {
        user_id: userId,
        obligation_id: created.id,
        due_date: nextDueDate,
        expected_amount: parsed.amount,
        status: "upcoming",
        installment_number: parsed.obligation_type === "emi" ? 1 : null,
      },
      { onConflict: "obligation_id,due_date" }
    );
    return {
      reply: `Added ${parsed.name} (₹${parsed.amount.toLocaleString("en-IN")}, ${parsed.cycle}), next due ${nextDueDate}.`,
      action: "add_obligation",
    };
  }

  if (parsed.intent === "query_summary") {
    if (parsed.query_type === "due_soon") {
      const { data: bills } = await supabase
        .from("obligations")
        .select("name, amount, next_due_date")
        .eq("user_id", userId)
        .eq("is_paid_current", false)
        .order("next_due_date", { ascending: true })
        .limit(5);

      if (!bills || bills.length === 0) {
        return { reply: "You have no unpaid bills coming up!", action: "query_summary" };
      }
      const lines = bills.map(
        (b) => `• ${b.name}: ₹${Number(b.amount).toLocaleString("en-IN")} (due ${b.next_due_date})`
      );
      return { reply: `Upcoming bills:\n${lines.join("\n")}`, action: "query_summary" };
    }

    if (parsed.query_type === "events_soon") {
      const { data: events } = await supabase
        .from("events")
        .select("title, event_date, type")
        .eq("user_id", userId)
        .gte("event_date", todayIso)
        .order("event_date", { ascending: true })
        .limit(5);

      if (!events || events.length === 0) {
        return { reply: "No upcoming birthdays or expiries found.", action: "query_summary" };
      }
      const lines = events.map((e) => `• ${e.title} (${e.event_date})`);
      return { reply: `Upcoming dates:\n${lines.join("\n")}`, action: "query_summary" };
    }

    // Default: spending summary this month
    const monthStart = `${todayIso.slice(0, 7)}-01T00:00:00Z`;
    const { data: txns } = await supabase
      .from("transactions")
      .select("amount")
      .eq("user_id", userId)
      .gte("occurred_at", monthStart);

    const total = (txns ?? []).reduce((sum, t) => sum + Number(t.amount), 0);
    return {
      reply: `You've spent ₹${total.toLocaleString("en-IN")} so far this month.`,
      action: "query_summary",
    };
  }

  return {
    reply: parsed.reason,
    action: "unknown",
  };
}

export async function linkTelegramWithCode(
  adminClient: SupabaseClient,
  chatId: string,
  code: string
): Promise<string> {
  const cleanCode = code.trim();
  if (!/^[0-9]{6}$/.test(cleanCode)) {
    return "Invalid code format. Please send `/start 123456` using the 6-digit code from Settings.";
  }

  const { data: linkRow } = await adminClient
    .from("bot_link_codes")
    .select("*")
    .eq("code", cleanCode)
    .is("used_at", null)
    .single();

  if (!linkRow) {
    return "This linking code is invalid or already used. Generate a fresh code in LifeOS Settings.";
  }

  if (linkRow.attempts >= 3) {
    return "Too many failed attempts. Please generate a new code in Settings.";
  }

  if (new Date(linkRow.expires_at) < new Date()) {
    return "This code has expired (valid for 5 minutes). Please generate a new one in Settings.";
  }

  const { error: profileError } = await adminClient
    .from("profiles")
    .update({ telegram_chat_id: chatId })
    .eq("id", linkRow.user_id);

  if (profileError) {
    await adminClient
      .from("bot_link_codes")
      .update({ attempts: linkRow.attempts + 1 })
      .eq("id", linkRow.id);
    return "Could not link Telegram account. That Telegram account may already be linked.";
  }

  await adminClient
    .from("bot_link_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", linkRow.id);

  return "Telegram linked to LifeOS! Try sending: '450 coffee' or 'What bills are due?'";
}
