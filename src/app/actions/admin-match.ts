"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toActionError, type ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";
import { adminDb } from "@/lib/admin/session";
import { MESSAGE_MAX } from "@/lib/moderation";
import { kickSafetyScan } from "@/lib/safety/scanner";

/** Matching, approvals and program messages. The database checks the admin and every rule again. */
const uuid = z.string().uuid();

function done(message: string): ActionState {
  kickEmails();
  revalidatePath("/admin", "layout");
  return { ok: true, message };
}
const bad = (message: string): ActionState => ({ ok: false, error: { message } });

export async function matchStudent(input: { studentId: string; tutorId: string; subjectId: string }): Promise<ActionState> {
  const p = z.object({ studentId: uuid, tutorId: uuid, subjectId: uuid }).safeParse(input);
  if (!p.success) return bad("Pick a student and a tutor.");
  const db = await adminDb();
  const { error } = await db.rpc("admin_match", { p_student: p.data.studentId, p_tutor: p.data.tutorId, p_subject: p.data.subjectId });
  return error ? { ok: false, error: toActionError(error) } : done("Matched. Both were emailed.");
}

export async function endMatch(input: { id: string; reason: string }): Promise<ActionState> {
  const p = z.object({ id: uuid, reason: z.string().trim().min(1).max(300) }).safeParse(input);
  if (!p.success) return bad("Record a short reason.");
  const db = await adminDb();
  const { error } = await db.rpc("admin_unmatch", { p_id: p.data.id, p_reason: p.data.reason });
  return error ? { ok: false, error: toActionError(error) } : done("Match ended.");
}

export async function remindTutorParent(tutorId: string): Promise<ActionState> {
  if (!uuid.safeParse(tutorId).success) return bad("Tutor not found.");
  const db = await adminDb();
  const { error } = await db.rpc("admin_remind_tutor_parent", { p_tutor: tutorId });
  return error ? { ok: false, error: toActionError(error) } : done("Reminder sent to their parent.");
}

/** `to` is "families", "tutors", "thread:<id>", or one person: "family:<student id>", "tutor:<id>", "parent:<account id>",
 * and by email "tutor_parent:<tutor id>" or "student_parent:<student id>". */
export async function sendProgramMessage(input: { to: string; body: string }): Promise<ActionState> {
  const m = /^(?:(families|tutors)|(family|tutor|parent|tutor_parent|student_parent|thread):([0-9a-f-]{36}))$/.exec(typeof input?.to === "string" ? input.to : "");
  if (!m) return bad("Choose who to message.");
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body || body.length > MESSAGE_MAX) return bad(`Write a message of up to ${MESSAGE_MAX} characters.`);
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_message_send", { p_audience: m[1] ?? m[2], p_id: m[3] ?? null, p_body: body });
  if (error) return { ok: false, error: toActionError(error) };
  if (!data) return bad("Nobody can be messaged yet, so nothing was sent.");
  kickSafetyScan();
  revalidatePath("/dashboard/messages");
  return done(data === 1 ? "Sent." : `Sent to ${data} people.`);
}
