import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One-click unsubscribe (RFC 8058) for emails to form sign-ups. Mail apps like
 * Gmail show their own "Unsubscribe" button for emails with a List-Unsubscribe
 * header and POST here when it's pressed. Only POST changes anything: a GET
 * (a link scanner, say) never does. The token in the email is all it needs.
 */
export async function POST(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t") ?? "";
  if (!UUID.test(t)) return NextResponse.json({ error: "bad token" }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await db.rpc("form_contact_unsubscribe", { p_token: t });
  if (error) {
    console.error("[outreach] one-click unsubscribe failed:", error.message);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  // Same answer whether or not the token matched, so it reveals nothing.
  return NextResponse.json({ ok: true });
}
