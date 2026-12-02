import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`bot-link:${user.id}`, 5, 300_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many link code requests. Wait 5 minutes." }, { status: 429 });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    const { error } = await supabase.from("bot_link_codes").insert({
      user_id: user.id,
      code,
      expires_at: expiresAt,
    });

    if (error) {
      return NextResponse.json({ error: "Could not generate code" }, { status: 500 });
    }

    return NextResponse.json({ code, expiresAt });
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
