import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * DPDP Act Compliance: Export all user data as JSON
 */
export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [profile, obligations, transactions, events] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("obligations").select("*").eq("user_id", user.id),
      supabase.from("transactions").select("*").eq("user_id", user.id),
      supabase.from("events").select("*").eq("user_id", user.id),
    ]);

    return new NextResponse(
      JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          email: user.email,
          profile: profile.data,
          obligations: obligations.data ?? [],
          transactions: transactions.data ?? [],
          events: events.data ?? [],
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": 'attachment; filename="lifeos-data-export.json"',
        },
      }
    );
  } catch {
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}

/**
 * DPDP Act Compliance: Permanently delete account and cascade all user rows
 */
export async function DELETE() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = createAdminClient();
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) {
      return NextResponse.json({ error: "Could not delete account" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Deletion failed" }, { status: 500 });
  }
}
