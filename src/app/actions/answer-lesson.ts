"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { verifyAnswerToken } from "@/lib/links";
import { createServiceClient } from "@/lib/supabase/admin";
import { toActionError, type ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";

const input = z.object({
  token: z.string().max(200),
  question: z.enum(["lesson", "move"]),
  accept: z.boolean(),
  /** The time on the person's screen. If it has changed since, nothing is booked. */
  start: z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v))),
  minutes: z.number().int().positive(),
});

/** Confirm or decline a lesson, or a request to move one. The signed token is the credential. */
export async function answerLesson(raw: z.input<typeof input>): Promise<ActionState> {
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: { message: "Something was missing. Please try again." } };
  const { token, question, accept, start, minutes } = p.data;
  const check = verifyAnswerToken(token);
  if (!check.ok) return { ok: false, error: { message: check.reason === "expired" ? "This link has expired." : "This link isn’t valid." } };
  const db = createServiceClient();
  if (!db) return { ok: false, error: { message: "Answering isn’t available right now. Please try again later." } };
  const { error } = await db.rpc("answer_lesson_by_link", {
    p_session: check.id,
    p_side: check.side,
    p_question: question,
    p_accept: accept,
    p_start: start,
    p_minutes: minutes,
  });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath("/dashboard", "layout");
  revalidatePath(`/lesson/${token}`);
  return { ok: true };
}
