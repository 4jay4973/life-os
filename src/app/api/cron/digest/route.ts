import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTelegramMessage } from "@/lib/channels/telegram";

function verifyCronSecret(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authHeader?.startsWith("Bearer ")) return false;

  const provided = authHeader.slice(7);
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getLocalHour(timezone: string): number {
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(new Date());
    return Number.parseInt(hourStr, 10) % 24;
  } catch {
    return new Date().getUTCHours();
  }
}

export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const todayIso = new Date().toISOString().slice(0, 10);
    const threeDaysLater = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const sevenDaysLater = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

    const { data: profiles } = await admin
      .from("profiles")
      .select("id, timezone, digest_hour, telegram_chat_id")
      .not("telegram_chat_id", "is", null);

    let sentCount = 0;

    for (const profile of profiles ?? []) {
      const localHour = getLocalHour(profile.timezone);
      if (localHour !== profile.digest_hour) continue;

      // Idempotency check
      const { data: existingLog } = await admin
        .from("notification_logs")
        .select("id")
        .eq("user_id", profile.id)
        .eq("notif_type", "morning_digest")
        .eq("sent_date", todayIso)
        .maybeSingle();

      if (existingLog) continue;

      const [{ data: bills }, { data: events }] = await Promise.all([
        admin
          .from("obligations")
          .select("name, amount, next_due_date")
          .eq("user_id", profile.id)
          .eq("status", "active")
          .eq("is_paid_current", false)
          .gt("amount", 0)
          .lte("next_due_date", threeDaysLater)
          .order("next_due_date", { ascending: true }),
        admin
          .from("events")
          .select("title, event_date, type")
          .eq("user_id", profile.id)
          .gte("event_date", todayIso)
          .lte("event_date", sevenDaysLater)
          .order("event_date", { ascending: true }),
      ]);

      const lines: string[] = ["☀️ Good morning! Here is your LifeOS briefing:"];
      if (bills && bills.length > 0) {
        lines.push("\n💳 Due in next 3 days:");
        for (const b of bills) {
          lines.push(`• ${b.name}: ₹${Number(b.amount).toLocaleString("en-IN")} (${b.next_due_date})`);
        }
      }
      if (events && events.length > 0) {
        lines.push("\n🎂 Upcoming this week:");
        for (const e of events) {
          lines.push(`• ${e.title} (${e.event_date})`);
        }
      }
      if ((!bills || bills.length === 0) && (!events || events.length === 0)) {
        lines.push("\n✅ No urgent bills or events today. Have a calm day!");
      }

      if (profile.telegram_chat_id) {
        const ok = await sendTelegramMessage(profile.telegram_chat_id, lines.join("\n"));
        if (ok) {
          await admin.from("notification_logs").insert({
            user_id: profile.id,
            notif_type: "morning_digest",
            sent_date: todayIso,
          });
          sentCount += 1;
        }
      }
    }

    return NextResponse.json({ ok: true, sentCount });
  } catch {
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
