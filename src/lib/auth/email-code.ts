import "server-only";
import { createHmac, randomInt } from "node:crypto";
import { headers } from "next/headers";
import { createServiceClient } from "../supabase/admin";
import { emailProvider, fallbackProvider, sendWithBackup, type EmailProvider } from "../email/provider";
import { logBackupUsed } from "../email/backup-log";
import { BrevoError } from "../email/brevo";
import { renderEmail } from "../email/templates";
import { toActionError, type ActionError } from "../errors";

/**
 * Sign-up, sign-in and password-reset codes, delivered by the app's own email provider
 * (Brevo in production) instead of Supabase Auth's mailer.
 *
 * Only an HMAC of each code is stored (keyed with the service-role key, which
 * never leaves the server), so a database leak doesn't reveal live codes.
 * Rate limits and the 5-attempt lockout live in the database functions.
 */
export type CodePurpose = "signup" | "reset" | "signin";
export type CodeCheck = "ok" | "invalid" | "expired" | "locked" | "missing";

export const CODE_LENGTH = 6;
export const CODE_TTL_MINUTES = 10;

export function generateCode(): string {
  return randomInt(0, 10 ** CODE_LENGTH).toString().padStart(CODE_LENGTH, "0");
}

export function hashCode(email: string, purpose: CodePurpose, code: string, key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""): string {
  return createHmac("sha256", `tfac-email-code:${key}`).update(`${purpose}:${email.trim().toLowerCase()}:${code}`).digest("hex");
}

/** Normalizes what a person typed ("123 456", "123-456") to digits, or null if it can't be a code. */
export function normalizeCode(input: unknown): string | null {
  const digits = String(input ?? "").replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(digits) ? digits : null;
}

export const CODE_MESSAGES: Record<Exclude<CodeCheck, "ok">, string> = {
  invalid: "That code isn’t right. Check the latest email and try again.",
  expired: "That code has expired. Request a new one below.",
  locked: "Too many wrong tries, so that code no longer works. Request a new one below.",
  missing: "That code isn’t valid anymore. Request a new one below.",
};

export const SETUP_ERROR: ActionError = {
  message: "Email sign-up isn’t available right now. Please try again later.",
  code: "EMAIL_NOT_CONFIGURED",
};

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

export function serviceOrNull() {
  const supabase = createServiceClient();
  if (!supabase || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[auth] SUPABASE_SERVICE_ROLE_KEY is not set; email codes are unavailable.");
    return null;
  }
  return supabase;
}

/**
 * Issues a code and emails it. When `deliver` is false the code is issued
 * (so rate limits behave identically) but nothing is sent — used for sign-ins and
 * password resets on emails with no account, so responses don't reveal who has one.
 */
export async function sendEmailCode(opts: {
  email: string;
  purpose: CodePurpose;
  name?: string | null;
  deliver?: boolean;
}): Promise<{ ok: true } | { ok: false; error: ActionError }> {
  const supabase = serviceOrNull();
  const provider = emailProvider();
  const missing = provider.missingConfig();
  if (missing.length) console.error(`[auth] email provider "${provider.name}" is missing: ${missing.join(", ")}`);
  if (!supabase || (missing.length && !fallbackProvider())) return { ok: false, error: SETUP_ERROR };

  const email = opts.email.trim().toLowerCase();
  const code = generateCode();
  const { data: sendId, error } = await supabase.rpc("issue_email_code", {
    p_email: email,
    p_purpose: opts.purpose,
    p_code_hash: hashCode(email, opts.purpose, code),
    p_ip: (await clientIp()) ?? undefined,
    p_ttl_minutes: CODE_TTL_MINUTES,
  });
  if (error) return { ok: false, error: toActionError(error, "We couldn’t send a code right now. Please try again.") };
  if (opts.deliver === false) return { ok: true };

  const rendered = renderEmail("verification_code", {
    code,
    purpose: opts.purpose,
    minutes: CODE_TTL_MINUTES,
    recipient_first: opts.name?.trim().split(/\s+/)[0] ?? "",
  });
  const outgoing = { to: email, toName: opts.name ?? null, email: rendered!, tag: "otp" };
  // A code is the one email worth sending twice rather than not at all.
  const sent = await sendWithBackup(outgoing, { provider, duplicateOk: true });
  if (sent.ok) {
    if (sent.mainError) await logBackupUsed(supabase, { template: "verification_code", provider: provider.name, backup: sent.via, error: sent.mainError });
    return { ok: true };
  }
  const e = sent.error;
  const reason = e instanceof Error ? e.message : String(e);
  console.error(`[auth] could not send ${opts.purpose} code via ${provider.name}:`, reason);
  // Leave a trace the admin console can show (Activity log), without the code itself.
  const { error: logErr } = await supabase.rpc("log_app_event", {
    p_actor: null as unknown as string,
    p_action: "email.code_failed",
    p_target_type: "email",
    p_target_id: null as unknown as string,
    p_data: { to: email, purpose: opts.purpose, provider: provider.name, reason: reason.slice(0, 200) } as never,
  });
  if (logErr) console.error("[auth] could not log the failed code email:", logErr.message);
  // Forgive this send so the person can retry straight away.
  await supabase.rpc("clear_email_code", { p_email: email, p_purpose: opts.purpose, p_send_id: sendId ?? undefined });
  return { ok: false, error: sendFailure(e, provider) };
}

/** An SMTP refusal as the HTTP status Brevo's API would give for the same problem. */
function smtpStatus(e: unknown): number | null {
  const { code, command, responseCode = 0 } = (e ?? {}) as { code?: string; command?: string; responseCode?: number };
  if (responseCode >= 400 && responseCode < 500) return 429;
  if (code === "EAUTH") return 401;
  if (responseCode >= 500 && command === "MAIL FROM") return 403; // the sender isn't verified
  if (responseCode >= 500 && command === "RCPT TO") return 400;
  return null;
}

/** What to tell the person when a code couldn't be sent: never blame them for our setup. */
export function sendFailure(e: unknown, provider: Pick<EmailProvider, "name">): ActionError {
  const status = e instanceof BrevoError ? e.status : smtpStatus(e);
  if (status === 401 || status === 403) {
    console.error(`[auth] ${provider.name} refused our credentials. Check the login, the key and the verified sender.`);
    return SETUP_ERROR;
  }
  if (status === 429) return { message: "Lots of emails are going out right now. Please try again in a minute.", code: "SEND_BUSY" };
  if (status === 400) return { message: "We couldn’t send to that address. Please check it and try again.", code: "SEND_FAILED" };
  return { message: "We couldn’t send the email just now. Please try again in a minute.", code: "SEND_FAILED" };
}

/**
 * Sign-up with an email that already has an account: behave exactly like a
 * normal sign-up (a code is issued under the same rate limits, and the page
 * moves on to "check your email") so the response doesn't reveal that the
 * account exists. The inbox owner gets a "you already have an account" email
 * instead of a code, so the code step can never succeed.
 */
export async function sendAccountExistsNotice(email: string): Promise<{ ok: true } | { ok: false; error: ActionError }> {
  const issued = await sendEmailCode({ email, purpose: "signup", deliver: false });
  if (!issued.ok) return issued;
  const rendered = renderEmail("account_exists", { recipient_first: "" });
  const sent = await sendWithBackup({ to: email.trim().toLowerCase(), toName: null, email: rendered! }, { duplicateOk: true });
  if (!sent.ok) console.error("[auth] could not send account-exists notice:", sent.error instanceof Error ? sent.error.message : sent.error);
  return { ok: true };
}

/**
 * Signing in with an email that has no account: the page behaves the same (a code is
 * issued under the same limits, and nothing says the account is missing), and the inbox
 * owner is told there's no account yet and how to register, so nobody waits for a code
 * that isn't coming.
 */
export async function sendNoAccountNotice(email: string): Promise<{ ok: true } | { ok: false; error: ActionError }> {
  const issued = await sendEmailCode({ email, purpose: "signin", deliver: false });
  if (!issued.ok) return issued;
  const rendered = renderEmail("no_account", { recipient_first: "" });
  const sent = await sendWithBackup({ to: email.trim().toLowerCase(), toName: null, email: rendered! }, { duplicateOk: true });
  if (!sent.ok) console.error("[auth] could not send no-account notice:", sent.error instanceof Error ? sent.error.message : sent.error);
  return { ok: true };
}

export async function checkEmailCode(email: string, purpose: CodePurpose, code: string): Promise<CodeCheck | "error"> {
  const supabase = serviceOrNull();
  if (!supabase) return "error";
  const normalized = email.trim().toLowerCase();
  const { data, error } = await supabase.rpc("check_email_code", {
    p_email: normalized,
    p_purpose: purpose,
    p_code_hash: hashCode(normalized, purpose, code),
  });
  if (error) {
    console.error("[auth] check_email_code failed:", error.message);
    return "error";
  }
  return data as CodeCheck;
}

export async function clearEmailCode(email: string, purpose: CodePurpose) {
  const supabase = serviceOrNull();
  await supabase?.rpc("clear_email_code", { p_email: email.trim().toLowerCase(), p_purpose: purpose });
}

export async function findAuthUser(email: string): Promise<{ id: string; confirmed: boolean } | null | "error"> {
  const supabase = serviceOrNull();
  if (!supabase) return "error";
  const { data, error } = await supabase.rpc("auth_user_by_email", { p_email: email.trim().toLowerCase() });
  if (error) {
    console.error("[auth] auth_user_by_email failed:", error.message);
    return "error";
  }
  return data?.[0] ?? null;
}
