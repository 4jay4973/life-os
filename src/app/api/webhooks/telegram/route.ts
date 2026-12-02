import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyTelegramSecret, sendTelegramMessage } from "@/lib/channels/telegram";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { linkTelegramWithCode, processAssistantCommand } from "@/services/assistant.service";

const telegramUpdateSchema = z.object({
  message: z
    .object({
      chat: z.object({ id: z.union([z.number(), z.string()]) }),
      text: z.string().max(1000).optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
    if (!verifyTelegramSecret(secretHeader)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rl = checkRateLimit(`tg-webhook:${ip}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limited" }, { status: 429 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = telegramUpdateSchema.safeParse(rawBody);
    if (!parsed.success || !parsed.data.message?.text) {
      return NextResponse.json({ ok: true });
    }

    const chatId = String(parsed.data.message.chat.id);
    const text = parsed.data.message.text.trim();
    const admin = createAdminClient();

    // Handle /start <code> linking flow
    if (text.startsWith("/start")) {
      const code = text.replace("/start", "").trim();
      if (!code) {
        await sendTelegramMessage(
          chatId,
          "Welcome to LifeOS! Go to Settings → Connect Telegram in your app to get your 6-digit code, then send: /start 123456"
        );
        return NextResponse.json({ ok: true });
      }
      const reply = await linkTelegramWithCode(admin, chatId, code);
      await sendTelegramMessage(chatId, reply);
      return NextResponse.json({ ok: true });
    }

    // Look up linked user
    const { data: profile } = await admin
      .from("profiles")
      .select("id")
      .eq("telegram_chat_id", chatId)
      .single();

    if (!profile) {
      await sendTelegramMessage(
        chatId,
        "Your Telegram isn't linked yet. Open LifeOS → Settings → Connect Telegram to get a 6-digit code."
      );
      return NextResponse.json({ ok: true });
    }

    const userRl = checkRateLimit(`tg-user:${profile.id}`, 30, 60_000);
    if (!userRl.allowed) {
      await sendTelegramMessage(chatId, "You're sending messages a bit fast—please wait a minute.");
      return NextResponse.json({ ok: true });
    }

    const result = await processAssistantCommand(admin, profile.id, text, "telegram");
    await sendTelegramMessage(chatId, result.reply);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
