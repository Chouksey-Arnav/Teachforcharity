"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toActionError, type ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";
import { adminDb } from "@/lib/admin/session";
import { MAX_IMPORT_ROWS, parseFormResponses } from "@/lib/outreach/csv";

/**
 * Emailing people who filled out a Teach for a Cause Google Form, from the
 * admin console. Every action requires the unlocked admin console
 * (adminDb), and every database function re-checks private.is_admin().
 * Emails go through the normal email queue, from the program's address.
 */

type ImportResult = { added: number; updated: number; skipped: number };

/** Imports form responses (CSV or text copied from the responses sheet). The text is parsed again here; the browser's preview is never trusted. */
export async function importFormContacts(input: { text: string; formName?: string }): Promise<ActionState<ImportResult>> {
  const text = String(input?.text ?? "");
  if (!text.trim()) return { ok: false, error: { message: "Paste the responses, or choose the CSV file first." } };
  if (text.length > 5_000_000) return { ok: false, error: { message: "That file is too big. Import it in parts of up to 2,000 rows." } };
  const parsed = parseFormResponses(text, input?.formName);
  if (!parsed.emailColumn) return { ok: false, error: { message: "We couldn’t find an email column. Make sure the first row has the questions and one column holds email addresses." } };
  if (parsed.rows.length === 0) return { ok: false, error: { message: "No rows with a valid email address." } };
  if (parsed.rows.length > MAX_IMPORT_ROWS) return { ok: false, error: { message: `That’s ${parsed.rows.length} people. Import up to 2,000 at a time.` } };
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_form_contacts_import", { p_rows: parsed.rows as unknown as never });
  if (error) return { ok: false, error: toActionError(error) };
  const r = data as unknown as ImportResult;
  revalidatePath("/admin/outreach");
  return {
    ok: true,
    data: r,
    message: `Imported: ${r.added} new, ${r.updated} updated${r.skipped + parsed.skipped ? `, ${r.skipped + parsed.skipped} skipped without a valid email` : ""}.`,
  };
}

const audience = z.object({
  audience: z.enum(["all", "never_emailed", "form", "one"]),
  form: z.string().trim().max(120).optional(),
  contactId: z.string().uuid().optional(),
});

/** How many people a send would reach right now (unsubscribed people are never counted). */
export async function countOutreach(input: z.input<typeof audience>): Promise<ActionState<{ count: number }>> {
  const a = audience.safeParse(input);
  if (!a.success) return { ok: false, error: { message: "Choose who should get this email." } };
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_outreach_count", { p_audience: a.data.audience, p_form: a.data.form || null, p_contact: a.data.contactId ?? null });
  if (error) return { ok: false, error: toActionError(error) };
  return { ok: true, data: { count: data ?? 0 } };
}

const send = audience.extend({
  subject: z.string().trim().min(1, "Write a subject.").max(150, "Keep the subject under 150 characters."),
  body: z.string().trim().min(1, "Write a message.").max(5000, "Keep the message under 5,000 characters."),
  expected: z.number().int().min(1),
});

/**
 * Queues the email for everyone chosen. `expected` is the count the admin
 * confirmed; if the list changed since (someone signed up or unsubscribed),
 * nothing is sent and the admin sees the new number.
 */
export async function sendOutreach(input: z.input<typeof send>): Promise<ActionState<{ sent: number }>> {
  const v = send.safeParse(input);
  if (!v.success) return { ok: false, error: { message: v.error.issues[0]?.message ?? "Check the email and try again." } };
  const db = await adminDb();
  const p = { p_audience: v.data.audience, p_form: v.data.form || null, p_contact: v.data.contactId ?? null };
  const { data: now, error: countErr } = await db.rpc("admin_outreach_count", p);
  if (countErr) return { ok: false, error: toActionError(countErr) };
  if (now !== v.data.expected) return { ok: false, error: { message: `The list changed: this would now reach ${now} ${now === 1 ? "person" : "people"}. Check it and send again.` } };
  const { data, error } = await db.rpc("admin_outreach_send", { p_subject: v.data.subject, p_body: v.data.body, ...p });
  if (error) return { ok: false, error: toActionError(error) };
  kickEmails();
  revalidatePath("/admin/outreach");
  return { ok: true, data: { sent: data ?? 0 }, message: `Queued for ${data} ${data === 1 ? "person" : "people"}. They go out from the program’s address in the next minute or so.` };
}

export async function deleteFormContact(id: string): Promise<ActionState> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_form_contact_delete", { p_id: id });
  if (error) return { ok: false, error: toActionError(error) };
  revalidatePath("/admin/outreach");
  return { ok: true, message: "Removed." };
}
