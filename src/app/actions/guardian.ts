"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { toActionError, type ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";
import { kickAccountCheck } from "@/lib/verification/runner";

/**
 * Parent/guardian actions. The parent has no account: the 256-bit token from
 * their emailed link is the credential, and every function re-checks it in the
 * database. Tokens are validated for shape here so junk never reaches the DB.
 */
const token = z.string().regex(/^[0-9a-f]{64}$/);
const phone = z
  .string()
  .trim()
  .transform((s) => s.replace(/[^\d+]/g, ""))
  .refine((s) => /^\+?1?\d{10}$/.test(s), "Enter a 10-digit US phone number.")
  .transform((s) => {
    const d = s.replace(/\D/g, "").slice(-10);
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  });
const BAD_LINK: ActionState<never> = { ok: false, error: { message: "This link has expired. Ask for a new one below.", code: "INVALID_LINK" } };

const approval = z.object({ token, name: z.string().trim().min(2, "Enter your full name.").max(120) });

/** The browser that pressed the button, kept with the approval. Read from the request, not sent by the page. */
const userAgent = async () => (await headers()).get("user-agent")?.slice(0, 400);

/** A student's parent presses "I approve". The button is the signature (the page shows every term above it). */
export async function guardianApprove(input: z.input<typeof approval>): Promise<ActionState> {
  const p = approval.safeParse(input);
  if (!p.success) return p.error.issues.some((i) => i.path[0] === "token") ? BAD_LINK : { ok: false, error: { message: p.error.issues[0].message } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("guardian_approve", { p_token: p.data.token, p_name: p.data.name, p_user_agent: await userAgent() });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath(`/guardian/${p.data.token}`);
  return { ok: true };
}

/** Asked after approving, and optional: the number we'd call if something came up during a lesson. */
export async function guardianSetPhone(input: { token: string; phone: string }): Promise<ActionState> {
  if (!token.safeParse(input.token).success) return BAD_LINK;
  const p = phone.safeParse(input.phone);
  if (!p.success) return { ok: false, error: { message: p.error.issues[0].message } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("guardian_set_phone", { p_token: input.token, p_phone: p.data });
  if (error) return { ok: false, error: toActionError(error) };
  revalidatePath(`/guardian/${input.token}`);
  return { ok: true, message: "Saved. Only the program team can see it." };
}

export async function guardianRevoke(input: { token: string }): Promise<ActionState> {
  if (!token.safeParse(input.token).success) return BAD_LINK;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("guardian_revoke", { p_token: input.token });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath(`/guardian/${input.token}`);
  return { ok: true, message: `Consent withdrawn.${data ? ` ${data} upcoming lesson${data === 1 ? " was" : "s were"} cancelled.` : ""} Messaging and booking are paused.` };
}

const reportInput = z.object({
  token,
  category: z.enum(["safety", "conduct", "no_show", "technical", "other"]),
  description: z.string().trim().min(10, "Please describe what happened (at least 10 characters).").max(4000),
  tutorId: z.string().uuid().optional().or(z.literal("")),
});

export async function guardianReport(input: z.input<typeof reportInput>): Promise<ActionState> {
  const p = reportInput.safeParse(input);
  if (!p.success) return p.error.issues.some((i) => i.path[0] === "token") ? BAD_LINK : { ok: false, error: { message: p.error.issues[0].message } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("guardian_report", {
    p_token: p.data.token,
    p_category: p.data.category,
    p_description: p.data.description,
    p_tutor: p.data.tutorId || undefined,
  });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath(`/guardian/${p.data.token}`);
  return {
    ok: true,
    message:
      p.data.category === "safety" && p.data.tutorId
        ? "Report received. The tutor was paused immediately and the program team was alerted."
        : "Report received. The program team was alerted and will follow up by email.",
  };
}

export async function guardianDeleteAccount(input: { token: string; confirm: string }): Promise<ActionState> {
  if (!token.safeParse(input.token).success) return BAD_LINK;
  const supabase = await createClient();
  const { error } = await supabase.rpc("guardian_delete_account", { p_token: input.token, p_confirm: String(input.confirm ?? "").slice(0, 60) });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  return { ok: true, message: "The account was deleted." };
}

export async function guardianRequestLink(_: ActionState, form: FormData): Promise<ActionState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) return { ok: false, error: { message: "Enter a valid email address." } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("guardian_request_link", { p_email: email });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  // Same answer whether or not the email is on file.
  return { ok: true, message: "If that email belongs to a parent or guardian on file, a new link is on its way. Check spam if you don’t see it in a few minutes." };
}

// ---------------------------------------------------------------------------
// Parents of tutors: approve (or withdraw approval for) their teen volunteering
// ---------------------------------------------------------------------------
/** A tutor's parent presses "I approve". Same idea: the button is the signature. */
export async function tutorGuardianApprove(input: z.input<typeof approval>): Promise<ActionState<{ status: string }>> {
  const p = approval.safeParse(input);
  if (!p.success) return p.error.issues.some((i) => i.path[0] === "token") ? BAD_LINK : { ok: false, error: { message: p.error.issues[0].message } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tutor_guardian_approve_tap", { p_token: p.data.token, p_name: p.data.name, p_user_agent: await userAgent() });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  // The parent's approval is the last human step: the account check can now put the tutor live.
  kickAccountCheck();
  revalidatePath(`/guardian/tutor/${p.data.token}`);
  return { ok: true, data: { status: data as string } };
}

export async function tutorGuardianWithdraw(input: { token: string }): Promise<ActionState> {
  if (!token.safeParse(input.token).success) return BAD_LINK;
  const supabase = await createClient();
  const { error } = await supabase.rpc("tutor_guardian_withdraw", { p_token: input.token });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath(`/guardian/tutor/${input.token}`);
  return { ok: true, message: "Approval withdrawn. The tutor profile is paused and any upcoming lessons were cancelled." };
}
