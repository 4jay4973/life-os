import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { quickCaptureSchema } from "@/lib/validation";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { processAssistantCommand } from "@/services/assistant.service";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rl = checkRateLimit(`quick-capture:${user.id}:${ip}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
    }

    const body = await request.json().catch(() => null);
    const parsed = quickCaptureSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }

    const result = await processAssistantCommand(supabase, user.id, parsed.data.text, "web");
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
