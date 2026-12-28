import { NextResponse, type NextRequest } from "next/server";
import { requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { signRequestToken } from "@/lib/links";

/** From an alert or notification: "a tutor wants to teach you" opens that request's own page, whatever its state. */
export async function GET(request: NextRequest, { params }: RouteContext<"/dashboard/requests/[id]">) {
  await requireViewer(["family"]);
  const { id } = await params;
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  const token = signRequestToken(id);
  const db = createServiceClient();
  if (!token || !db) return go("/dashboard#requests");
  const { data } = await db.rpc("tutor_request_for_link", { p_request: id });
  const student = (data as { student_id?: string } | null)?.student_id;
  if (!student) return go("/dashboard#requests");
  // Only for a request about the viewer's own student (row security decides).
  const { data: mine } = await (await createClient()).from("students").select("id").eq("id", student).maybeSingle();
  return go(mine ? `/request/${encodeURIComponent(token)}` : "/dashboard#requests");
}
