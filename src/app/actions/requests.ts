"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { verifyRequestToken } from "@/lib/links";
import { toActionError, type ActionState } from "@/lib/errors";
import { messageViolation } from "@/lib/moderation";
import { kickEmails } from "@/lib/email/kick";

const ask = z.object({ studentId: z.string().uuid(), subjectId: z.string().uuid(), note: z.string().trim().max(300).optional() });

/** A tutor asks to teach a student. The student gets an email with their own link to answer. */
export async function requestStudent(input: z.input<typeof ask>): Promise<ActionState> {
  const p = ask.safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Please check the form and try again." } };
  const bad = p.data.note ? messageViolation(p.data.note) : null;
  if (bad) return { ok: false, error: { message: `Your note can’t include ${bad}.` } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("tutor_request", { p_student: p.data.studentId, p_subject: p.data.subjectId, p_note: p.data.note || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

const answer = z.object({ token: z.string().max(200), accept: z.boolean() });

/** "Yes" or "Not now" to a tutor's request, from the emailed link or Home. The signed token is the credential. */
export async function answerRequest(input: z.input<typeof answer>): Promise<ActionState> {
  const p = answer.safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Something was missing. Please try again." } };
  const check = verifyRequestToken(p.data.token);
  if (!check.ok) return { ok: false, error: { message: check.reason === "expired" ? "This link has expired. The tutor can send a new request." : "This link isn’t valid." } };
  const db = createServiceClient();
  if (!db) return { ok: false, error: { message: "Answering isn’t available right now. Please try again later." } };
  const { error } = await db.rpc("answer_tutor_request", { p_request: check.id, p_accept: p.data.accept });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath("/dashboard", "layout");
  revalidatePath(`/request/${p.data.token}`);
  return { ok: true };
}
