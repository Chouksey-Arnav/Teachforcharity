import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * New Google Form answers, pushed by the small Apps Script in
 * docs/GOOGLE_FORMS.md the moment someone submits. Off unless
 * FORMS_WEBHOOK_SECRET is set; the script sends it as a bearer token.
 *
 * Body: { email, name?, form?, submitted_at?, answers?: { question: answer } }
 */
function authorized(header: string | null): boolean {
  const secret = process.env.FORMS_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 24 || !header?.startsWith("Bearer ")) return false;
  const a = createHash("sha256").update(header.slice(7).trim()).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export async function POST(req: NextRequest) {
  if (!authorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 64_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const answers: Record<string, string> = {};
  if (body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)) {
    for (const [k, v] of Object.entries(body.answers as Record<string, unknown>).slice(0, 40)) {
      const val = Array.isArray(v) ? v.map(String).join(", ") : String(v ?? "");
      if (val.trim()) answers[k.slice(0, 120)] = val.trim().slice(0, 500);
    }
  }
  const ts = clip(body.submitted_at, 40);
  const submitted = ts && !Number.isNaN(Date.parse(ts)) ? new Date(ts).toISOString() : null;
  const db = createServiceClient();
  if (!db) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const { data, error } = await db.rpc("form_contact_intake", {
    p_email: clip(body.email, 254),
    p_name: clip(body.name, 120) || null,
    p_form: clip(body.form, 120) || null,
    p_submitted: submitted,
    p_answers: answers,
  });
  if (error) {
    console.error("[forms] intake failed:", error.message);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ result: data }, { status: data === "skipped" ? 422 : 200 });
}
