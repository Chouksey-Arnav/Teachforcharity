"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { toActionError, type ActionError, type ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";
import { drainOutbox } from "@/lib/email/worker";
import { emailProvider } from "@/lib/email/provider";
import { SITE } from "@/lib/site";
import { adminDb, requireAdmin } from "@/lib/admin/session";
import { createClient } from "@/lib/supabase/server";
import { logAppEvent } from "@/lib/audit";
import { handOff, redeemToken } from "@/lib/auth/hand-off";
import { recordSignInDevice } from "@/lib/auth/sign-in-device";
import { safeNext } from "@/lib/redirect";
import { adminEmails } from "@/lib/admin/state";
import { ADMIN_COOKIE, adminCookieKey, adminCookieOptions, checkAdminPassword, makeAdminCookie } from "@/lib/admin/gate";
import { CODE_LENGTH, CODE_MESSAGES, SETUP_ERROR, checkEmailCode, clearEmailCode, findAuthUser, normalizeCode, sendEmailCode, serviceOrNull } from "@/lib/auth/email-code";
import { forgetSwitch, rememberTutor, signedInUserId } from "@/lib/admin/switch";
import { ADMIN_SETUP, isMissingFunction } from "@/lib/admin/setup";
import { runSafetyScan } from "@/lib/safety/scanner";
import { runAccountChecks } from "@/lib/verification/runner";

/**
 * Admin console actions. Every one goes through adminDb(), which requires a
 * signed-in admin and returns that admin's own
 * database client — and every admin database function re-checks the caller
 * (private.is_admin()) on its own.
 */
const uuid = z.string().uuid();

function ok(message?: string): ActionState {
  kickEmails();
  revalidatePath("/admin", "layout");
  return { ok: true, message };
}

// ---------------------------------------------------------------------------
// Sign in / out: one admin password, checked on the server against a hash
// (src/lib/admin/gate.ts). A correct password signs in the program's admin
// account (or, with an emailed code, creates your own) and sets a signed,
// httpOnly console cookie. The database throttles wrong guesses for everyone,
// and logs every try.
// ---------------------------------------------------------------------------
const WRONG_PASSWORD = "That password isn’t right.";
const TOO_MANY = "Too many wrong tries. Please wait 15 minutes and try again.";

/** Who is trying, for throttling: the first forwarded address (Vercel sets it), else a shared bucket. */
async function callerKey(): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return `admin-gate:${ip}`;
}

type Gate = { ok: true; svc: NonNullable<ReturnType<typeof serviceOrNull>>; key: Buffer } | { ok: false; error: ActionError };

/** The one check of the admin password, throttled and logged. Signing in and creating an account both go through it. */
async function passGate(form: FormData): Promise<Gate> {
  const password = String(form.get("password") ?? "");
  if (!password) return { ok: false, error: { message: "Enter the admin password." } };
  const svc = serviceOrNull();
  const key = adminCookieKey();
  if (!svc || !key) return { ok: false, error: ADMIN_SETUP.env };

  const caller = await callerKey();
  const { data: allowed, error: throttleErr } = await svc.rpc("admin_gate_allowed", { p_key: caller });
  if (throttleErr) {
    console.error("[admin] admin_gate_allowed failed:", throttleErr.message);
    if (isMissingFunction(throttleErr)) return { ok: false, error: ADMIN_SETUP.database };
    return { ok: false, error: { message: "The admin password check couldn’t reach the database. Please try again in a minute.", code: "ADMIN_DB_UNREACHABLE" } };
  }
  if (!allowed) return { ok: false, error: { message: TOO_MANY } };

  const right = checkAdminPassword(password);
  const { error: recordErr } = await svc.rpc("admin_gate_result", { p_key: caller, p_ok: right });
  if (recordErr) console.error("[admin] admin_gate_result failed:", recordErr.message);
  return right ? { ok: true, svc, key } : { ok: false, error: { message: WRONG_PASSWORD } };
}

export async function adminUnlock(_: ActionState, form: FormData): Promise<ActionState> {
  const gate = await passGate(form);
  if (!gate.ok) return gate;
  const { svc, key } = gate;

  // Already signed in with an admin account of their own: open the console as them.
  const me = await signedInUserId();
  if (me) {
    const { data: mine } = await (await createClient()).from("profiles").select("role").eq("id", me).maybeSingle();
    if (mine?.role === "admin") return openConsole(me, key, form);
  }

  // The program's admin account: created the first time, always an admin.
  const email = adminEmails()[0];
  const found = await findAuthUser(email);
  if (found === "error") return { ok: false, error: ADMIN_SETUP.account };
  let userId = found?.id ?? null;
  if (!userId) {
    const { data, error } = await svc.auth.admin.createUser({
      email,
      password: randomBytes(32).toString("base64url"),
      email_confirm: true,
      user_metadata: { role: "family", full_name: "Program admin" },
    });
    if (error || !data.user) {
      console.error("[admin] could not create the admin account:", error?.message);
      return { ok: false, error: { message: "We couldn’t set up the admin account. Please try again." } };
    }
    userId = data.user.id;
  }
  // ADMIN_EMAIL pointing at a tutor's own account would turn that tutor into an admin and take their dashboard away.
  const { data: roleBefore } = await svc.rpc("admin_signin_role", { p_email: email });
  if (roleBefore === "tutor")
    return { ok: false, error: { message: `${email} is a tutor account, so it can’t also be the admin account. Set ADMIN_EMAIL to a different address: you can switch between the two with one tap.`, code: "ADMIN_IS_TUTOR" } };
  return makeAdminAndOpen(gate, userId, email, form);
}

const adminDetails = z.object({
  fullName: z
    .string()
    .trim()
    .min(3, "Enter your first and last name.")
    .max(120)
    .refine((s) => s.includes(" "), "Enter your first and last name."),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
});

/** One account is one role: turning a tutor or parent into an admin would take their dashboard away. */
async function roleConflict(svc: NonNullable<ReturnType<typeof serviceOrNull>>, email: string): Promise<ActionError | null> {
  const { data: role, error } = await svc.rpc("admin_signin_role", { p_email: email });
  if (error) {
    console.error("[admin] admin_signin_role failed:", error.message);
    return isMissingFunction(error) ? ADMIN_SETUP.database : ADMIN_SETUP.account;
  }
  if (!role || role === "admin") return null;
  return { message: `${email} already has a ${role === "family" ? "student or parent" : role} account. Use a different email for your admin account.`, code: "ADMIN_EMAIL_TAKEN" };
}

/**
 * Create your own admin account, step 1. The admin password is what makes this safe to
 * offer: without it, anyone could make themselves an admin and read every child's records.
 */
export async function adminRegister(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = adminDetails.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: { message: parsed.error.issues[0].message } };
  const gate = await passGate(form);
  if (!gate.ok) return gate;
  const { email } = parsed.data;
  const conflict = await roleConflict(gate.svc, email);
  if (conflict) return { ok: false, error: conflict };
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: ADMIN_SETUP.account };
  const sent = await sendEmailCode({ email, purpose: "signin", mixup: existing ? null : "new_here" });
  // A cooldown means the code sent in the last minute still works.
  return sent.ok || sent.error.code === "CODE_COOLDOWN" ? { ok: true } : sent;
}

/** Step 2: the password again (nothing is remembered between steps) and the emailed code. Then they're in. */
export async function adminRegisterVerify(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = adminDetails.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: { message: "Something in your details changed. Go back and check them." } };
  const code = normalizeCode(form.get("code"));
  if (!code) return { ok: false, error: { message: `Enter the ${CODE_LENGTH}-digit code from the email.` } };
  const gate = await passGate(form);
  if (!gate.ok) return gate;
  const { email, fullName } = parsed.data;

  const check = await checkEmailCode(email, "signin", code);
  if (check === "error") return { ok: false, error: SETUP_ERROR };
  if (check !== "ok") return { ok: false, error: { message: CODE_MESSAGES[check], code: check.toUpperCase() } };
  const conflict = await roleConflict(gate.svc, email);
  if (conflict) return { ok: false, error: conflict };
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: ADMIN_SETUP.account };
  await clearEmailCode(email, "signin");

  let userId = existing?.id ?? null;
  if (existing && !existing.confirmed) await gate.svc.auth.admin.updateUserById(existing.id, { email_confirm: true });
  if (!userId) {
    const { data, error } = await gate.svc.auth.admin.createUser({ email, email_confirm: true, user_metadata: { role: "family", full_name: fullName } });
    if (error || !data.user) {
      console.error("[admin] could not create an admin account:", error?.message);
      return { ok: false, error: { message: "We couldn’t create your admin account. Please ask for a new code and try again." } };
    }
    userId = data.user.id;
  }
  return makeAdminAndOpen(gate, userId, email, form, !existing);
}

/** Gives an account the admin role, signs it in on this browser and opens the console. */
async function makeAdminAndOpen({ svc, key }: Extract<Gate, { ok: true }>, userId: string, email: string, form: FormData, justRegistered = false): Promise<ActionState> {
  const { error: promoteErr } = await svc.rpc("admin_signin_promote", { p_user: userId });
  if (promoteErr) {
    console.error("[admin] could not switch on admin access:", promoteErr.message);
    // Don't leave a parent account behind: it would block this email from trying again.
    if (justRegistered) await svc.auth.admin.deleteUser(userId);
    if (isMissingFunction(promoteErr)) return { ok: false, error: ADMIN_SETUP.database };
    return { ok: false, error: { message: "The password is right, but we couldn’t switch on admin access. Please try again." } };
  }

  if (justRegistered) await logAppEvent(userId, "admin.registered", "admin", userId);

  // Sign that account in on this browser without emailing anything: the server
  // makes a one-time sign-in token and redeems it straight away.
  const { data: link, error: linkErr } = await svc.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    console.error("[admin] could not make a sign-in token:", linkErr?.message);
    return { ok: false, error: ADMIN_SETUP.auth };
  }
  const supabase = await createClient();
  const wasSignedInAs = await signedInUserId();
  const token = { userId, tokenHash, type: "email" as const };
  const redeemed = await redeemToken(supabase, token);
  if (redeemed === "refused")
    await handOff({
      ...token,
      next: adminNext(form.get("next")) ?? "/admin",
      console: true,
      log: { action: "admin.login", target: "admin" },
      ...(wasSignedInAs ? { pair: { adminId: userId, tutorId: wasSignedInAs } } : {}),
    });
  if (redeemed !== "ok") return { ok: false, error: ADMIN_SETUP.auth };

  // Opened from a tutor's own session: from now on, one tap switches between the two.
  await rememberTutor(userId, wasSignedInAs);
  await recordSignInDevice(userId);
  return openConsole(userId, key, form);
}

/** The signed-in admin account gets the console cookie, and goes where they were headed. */
async function openConsole(userId: string, key: Buffer, form: FormData): Promise<never> {
  (await cookies()).set(ADMIN_COOKIE, makeAdminCookie(userId, key), adminCookieOptions());
  await logAppEvent(userId, "admin.login", "admin", userId);
  redirect(adminNext(form.get("next")) ?? "/admin");
}

export async function adminLogout() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) await logAppEvent(data.claims.sub, "admin.logout", "admin", data.claims.sub);
  await forgetSwitch();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

/** A same-site path inside the admin console, or null. */
function adminNext(next: unknown): string | null {
  const n = safeNext(next, "");
  return n === "/admin" || n.startsWith("/admin/") || n.startsWith("/admin?") ? n : null;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
export async function setTutorStatus(input: { tutorId: string; status: "pending" | "active" | "paused" | "removed"; reason?: string }): Promise<ActionState> {
  const p = z.object({ tutorId: uuid, status: z.enum(["pending", "active", "paused", "removed"]), reason: z.string().max(500).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_set_tutor_status", { p_tutor: p.data.tutorId, p_status: p.data.status, p_reason: p.data.reason || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(`Tutor is now ${p.data.status}.`);
}

export async function eraseAccount(input: { userId: string; reason: string; confirm: string }): Promise<ActionState> {
  const p = z.object({ userId: uuid, reason: z.string().trim().min(3, "Record a reason.").max(500), confirm: z.literal("ERASE", { message: "Type ERASE to confirm." }) }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: p.error.issues[0].message } };
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_erase_account", { p_user: p.data.userId, p_reason: p.data.reason });
  if (error) return { ok: false, error: toActionError(error) };
  revalidatePath("/admin", "layout");
  return {
    ok: true,
    message: data === "deleted" ? "Account deleted." : "Personal data erased and sign-in disabled. Lesson dates were kept for the tutor’s hour record.",
  };
}

export async function setRole(input: { email: string; role: "family" | "tutor" | "reviewer" | "admin"; partnerId?: string }): Promise<ActionState> {
  const p = z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(["family", "tutor", "reviewer", "admin"]), partnerId: uuid.optional().or(z.literal("")) }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Enter a valid email." } };
  const db = await adminDb();
  const { data: users, error: findErr } = await db.rpc("admin_find_user", { p_email: p.data.email });
  if (findErr) return { ok: false, error: toActionError(findErr) };
  const user = (users ?? []).find((u) => u.email === p.data.email);
  if (!user) return { ok: false, error: { message: "No account with that email. Ask them to sign up first, then try again." } };
  const { error } = await db.rpc("admin_set_role", { p_user: user.id, p_role: p.data.role, p_partner: p.data.partnerId || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(`${p.data.email} is now ${p.data.role === "admin" ? "an admin" : p.data.role === "family" ? "a family account" : `a ${p.data.role}`}.`);
}

// ---------------------------------------------------------------------------
// Reports, messages, safety
// ---------------------------------------------------------------------------
export async function updateIncident(input: { id: string; status: "open" | "reviewing" | "resolved"; notes?: string }): Promise<ActionState> {
  const p = z.object({ id: uuid, status: z.enum(["open", "reviewing", "resolved"]), notes: z.string().max(4000).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_update_incident", { p_incident: p.data.id, p_status: p.data.status, p_notes: p.data.notes || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  return ok("Report updated.");
}

export async function hideMessage(input: { id: string; hide: boolean }): Promise<ActionState> {
  if (!uuid.safeParse(input.id).success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_hide_message", { p_message: input.id, p_hide: input.hide });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(input.hide ? "Message hidden." : "Message restored.");
}

/** Hide (or restore) a practice task or note from a student's board while it's reviewed. */
export async function hidePractice(input: { id: string; hide: boolean }): Promise<ActionState> {
  if (!uuid.safeParse(input.id).success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_set_practice_hidden", { p_id: input.id, p_hidden: input.hide });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(input.hide ? "Hidden from the practice board." : "Restored to the practice board.");
}

export async function updateFlag(input: { id: number; status: "open" | "dismissed" | "actioned"; note?: string }): Promise<ActionState> {
  const p = z.object({ id: z.number().int().positive(), status: z.enum(["open", "dismissed", "actioned"]), note: z.string().max(2000).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_update_flag", { p_id: p.data.id, p_status: p.data.status, p_note: p.data.note || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(p.data.status === "dismissed" ? "Dismissed." : p.data.status === "actioned" ? "Marked as handled." : "Reopened.");
}

export async function runScanNow(): Promise<ActionState> {
  await adminDb();
  const r = await runSafetyScan("manual");
  revalidatePath("/admin", "layout");
  if (!r.ok) return { ok: false, error: { message: `Scan failed: ${r.error}` } };
  return { ok: true, message: `Scanned ${r.scanned} new message${r.scanned === 1 ? "" : "s"} · ${r.flagged} new flag${r.flagged === 1 ? "" : "s"}.` };
}

/** Runs the automated account check over every tutor now (the same as the daily run). */
export async function runAccountChecksNow(): Promise<ActionState> {
  await adminDb();
  const r = await runAccountChecks({ scope: "all", source: "manual" });
  revalidatePath("/admin", "layout");
  if (!r.ok) return { ok: false, error: { message: `Check failed: ${r.error}` } };
  return { ok: true, message: `Checked ${r.checked} tutor${r.checked === 1 ? "" : "s"} · ${r.verified} verified · ${r.review} to review · ${r.blocked} blocked · ${r.activated} went live.` };
}

// ---------------------------------------------------------------------------
// Lessons & hours
// ---------------------------------------------------------------------------
export async function resolveDispute(input: { sessionId: string; happened: boolean; note: string }): Promise<ActionState> {
  if (!uuid.safeParse(input.sessionId).success || !input.note.trim()) return { ok: false, error: { message: "Add a note explaining the decision." } };
  const db = await adminDb();
  const { error } = await db.rpc("resolve_dispute", { p_session: input.sessionId, p_happened: input.happened, p_note: input.note.trim() });
  if (error) return { ok: false, error: toActionError(error) };
  return ok("Dispute resolved.");
}

export async function reviewHours(input: { ids: string[]; approve: boolean; note?: string }): Promise<ActionState> {
  const p = z.object({ ids: z.array(uuid).min(1, "Select at least one lesson.").max(500), approve: z.boolean(), note: z.string().max(500).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: p.error.issues[0].message } };
  const db = await adminDb();
  const { data, error } = await db.rpc("review_sessions", { p_session_ids: p.data.ids, p_approve: p.data.approve, p_note: p.data.note || undefined });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(`${data} lesson${data === 1 ? "" : "s"} ${p.data.approve ? "verified" : "rejected"}.`);
}

// ---------------------------------------------------------------------------
// Partner, settings, email
// ---------------------------------------------------------------------------
const https = z.union([z.literal(""), z.string().trim().url().refine((u) => u.startsWith("https://"), "Links must start with https://")]);
const partner = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(2).max(160),
  short_name: z.string().trim().max(40).optional(),
  cause_title: z.string().trim().min(2).max(200),
  cause_description: z.string().trim().max(2000),
  donation_url: https,
  website_url: https,
  partnership_confirmed: z.boolean(),
});

export async function savePartner(input: z.input<typeof partner>): Promise<ActionState> {
  const p = partner.safeParse(input);
  if (!p.success) return { ok: false, error: { message: p.error.issues[0].message } };
  const db = await adminDb();
  const row = {
    name: p.data.name,
    short_name: p.data.short_name || null,
    cause_title: p.data.cause_title,
    cause_description: p.data.cause_description,
    donation_url: p.data.donation_url || null,
    website_url: p.data.website_url || null,
    partnership_confirmed: p.data.partnership_confirmed,
  };
  const { error } = p.data.id ? await db.from("partners").update(row).eq("id", p.data.id) : await db.from("partners").insert(row);
  if (error) return { ok: false, error: toActionError(error) };
  revalidatePath("/", "layout");
  return ok("Saved.");
}

export async function setCurrentPartner(id: string): Promise<ActionState> {
  if (!uuid.safeParse(id).success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_set_current_partner", { p_partner: id });
  if (error) return { ok: false, error: toActionError(error) };
  revalidatePath("/", "layout");
  return ok("Current partner updated.");
}

export async function updateSettings(input: { requireApproval: boolean; adminEmails: string }): Promise<ActionState> {
  const emails = input.adminEmails.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
  const bad = emails.find((e) => !z.string().email().safeParse(e).success);
  if (bad) return { ok: false, error: { message: `“${bad}” isn’t a valid email.` } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_update_settings", {
    p_require_tutor_approval: input.requireApproval,
    p_admin_emails: emails,
  });
  if (error) return { ok: false, error: toActionError(error) };
  return ok("Settings saved.");
}

export async function retryEmail(id: number): Promise<ActionState> {
  const db = await adminDb();
  const { error } = await db.rpc("admin_retry_email", { p_id: id });
  if (error) return { ok: false, error: toActionError(error) };
  return ok("Queued for retry.");
}

export async function sendQueuedNow(): Promise<ActionState> {
  await adminDb();
  const r = await drainOutbox(8);
  revalidatePath("/admin", "layout");
  if (!r.configured) return { ok: false, error: { message: `Email isn’t configured yet (provider: ${r.provider}). Missing: ${r.missing.join(", ")}.` } };
  return { ok: true, message: `Sent ${r.sent}, failed ${r.failed}.` };
}

/** Sends one email straight through the active provider (bypassing the queue) to check the settings. */
export async function sendTestEmail(to: string): Promise<ActionState> {
  const address = to.trim().toLowerCase();
  if (!z.string().email().safeParse(address).success) return { ok: false, error: { message: "Enter a valid email address." } };
  const me = await requireAdmin();
  const provider = emailProvider();
  const missing = provider.missingConfig();
  if (missing.length) return { ok: false, error: { message: `The ${provider.name} provider is missing: ${missing.join(", ")}.` } };
  try {
    await provider.send({
      to: address,
      email: {
        subject: `Test email from ${SITE.name}`,
        text: `This is a test email sent through the "${provider.name}" provider. If you can read this, email delivery works.`,
        html: `<p>This is a test email sent through the <strong>${provider.name}</strong> provider.</p><p>If you can read this, email delivery works.</p>`,
      },
    });
    await logAppEvent(me.userId, "email.test_sent", "email", null, { to: address, provider: provider.name });
    return { ok: true, message: `Sent via ${provider.name}. Check ${address} (and the spam folder).` };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await logAppEvent(me.userId, "email.test_failed", "email", null, { to: address, provider: provider.name, reason: reason.slice(0, 200) });
    return { ok: false, error: { message: `Sending failed via ${provider.name}: ${reason}` } };
  }
}

// ---------------------------------------------------------------------------
// Public contact form and waitlist
// ---------------------------------------------------------------------------
export async function setContactStatus(input: { id: string; status: "new" | "handled" }): Promise<ActionState> {
  if (!uuid.safeParse(input.id).success || !["new", "handled"].includes(input.status)) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.rpc("admin_set_contact_status", { p_id: input.id, p_status: input.status });
  if (error) return { ok: false, error: toActionError(error) };
  return ok(input.status === "handled" ? "Marked handled." : "Moved back to new.");
}

export async function removeWaitlistEntry(id: string): Promise<ActionState> {
  if (!uuid.safeParse(id).success) return { ok: false, error: { message: "Invalid request." } };
  const db = await adminDb();
  const { error } = await db.from("interest_signups").delete().eq("id", id);
  if (error) return { ok: false, error: toActionError(error) };
  const { data: me } = await db.auth.getUser();
  await logAppEvent(me.user?.id ?? null, "admin.waitlist_remove", "interest_signup", id);
  return ok("Removed.");
}
