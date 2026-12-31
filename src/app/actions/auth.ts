"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { ActionError, ActionState } from "@/lib/errors";
import { kickEmails } from "@/lib/email/kick";
import { safeNext } from "@/lib/redirect";
import { messageViolation } from "@/lib/moderation";
import { sameMailbox } from "@/lib/auth/mailbox";
import {
  CODE_LENGTH,
  CODE_MESSAGES,
  SETUP_ERROR,
  checkEmailCode,
  clearEmailCode,
  findAuthUser,
  normalizeCode,
  type CodePurpose,
  sendEmailCode,
  serviceOrNull,
} from "@/lib/auth/email-code";
import { botReason, makePageToken } from "@/lib/auth/form-guard";
import { PAGE_TOKEN, TOO_SOON, TOUCHED, TRAP } from "@/lib/auth/form-guard-fields";
import { forgetVerifiedEmail, rememberVerifiedEmail, verifiedEmail } from "@/lib/auth/verified-email";
import { LEAKED_PASSWORD_MESSAGE, isLeakedPassword } from "@/lib/auth/pwned";
import { handOff, redeemToken, serverRefused, type HandOff } from "@/lib/auth/hand-off";
import { recordSignInDevice } from "@/lib/auth/sign-in-device";
import { startAccount } from "@/lib/auth/start-account";
import { logAppEvent } from "@/lib/audit";
import { cookies } from "next/headers";
import { adminOnThisBrowser, endEarlierLinks, forgetSwitch, rememberTutor } from "@/lib/admin/switch";
import { PUSH_COOKIE } from "@/lib/push/cookie";

const passwordRule = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use 72 characters or fewer.")
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Use at least one letter and one number.");
const firstNameOnly = z
  .string()
  .trim()
  .min(1, "Enter your first name.")
  .max(40, "Just your first name, please.")
  .refine((v) => !/[0-9@/:<>]/.test(v), "Just your first name, please.");
const emailAddress = z.string().trim().toLowerCase().email("Please enter a valid email address.");
// One box on the form: who you are, and the Terms and Privacy Policy.
const agree = z.literal("on", { message: "Please check this box to continue." });

/** Nobody chooses a password to sign up: the emailed code proves who they are (they can add one later). */
const signUpSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("family"),
    fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
    email: emailAddress,
    agree,
    // First name of the child who invited this parent (from the invitation link), used to pre-fill onboarding.
    invitedChild: z.string().trim().max(40).optional(),
  }),
  z.object({
    role: z.literal("tutor"),
    fullName: z
      .string()
      .trim()
      .min(3, "Please enter your first and last name.")
      .max(120)
      .refine((s) => s.includes(" "), "Please enter your first and last name."),
    email: emailAddress,
    agree,
  }),
  // A middle schooler. This is everything we may hold before a parent approves (COPPA), so ask nothing else here.
  z.object({
    role: z.literal("student"),
    fullName: firstNameOnly,
    email: emailAddress,
    guardianName: z
      .string()
      .trim()
      .min(2, "Enter your parent or guardian’s name.")
      .max(120)
      .refine((v) => !/[0-9@/:<>]/.test(v), "Just their name, please."),
    guardianEmail: z.string().trim().toLowerCase().email("Enter your parent or guardian’s email address."),
    agree,
  }),
]);

type SignUp = z.infer<typeof signUpSchema>;

/** Problems zod can't see one field at a time. */
function crossFieldProblem(d: SignUp): Record<string, string> | null {
  if (d.role !== "student") return null;
  if (sameMailbox(d.email, d.guardianEmail)) return { guardianEmail: "That’s your own inbox. Use your parent or guardian’s email." };
  if (messageViolation(d.fullName)) return { fullName: "Please use your real first name." };
  if (messageViolation(d.guardianName)) return { guardianName: "Please use your parent’s real name." };
  return null;
}

function fieldErrorsOf(issues: { path: PropertyKey[]; message: string }[]) {
  const fieldErrors: Record<string, string> = {};
  for (const i of issues) fieldErrors[String(i.path[0])] ??= i.message;
  return fieldErrors;
}

const EXISTS = "We couldn’t create your account. If you already have one, sign in instead.";

type Sent = Awaited<ReturnType<typeof sendEmailCode>>;
/**
 * Go on to the "enter your code" box? Yes if one was just sent, and also if the database says to wait: it only
 * says that while a code of the same kind, sent in the last minute, still works (going back to fix a typo, say).
 */
const codeOnItsWay = (sent: Sent): sent is Extract<Sent, { ok: true }> => sent.ok || sent.error.code === "CODE_COOLDOWN";

/**
 * Stops bots from using this form to email a stranger. Returns what to answer instead of sending, or null to go on.
 * A bot gets `asIfSent`, exactly what a person sees. The admin's activity log gets the reason, but not the address:
 * it belongs to someone who never came here.
 */
async function holdBots<S extends ActionState<unknown>>(fields: Record<string, unknown>, purpose: CodePurpose, asIfSent: S) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Without the key no code can be sent; let sendEmailCode say so.
  const reason = key ? botReason(fields, key) : null;
  if (!reason) return null;
  // Our own page waits and tries again (useFormGuard), so nobody sees this.
  if (reason === "too_fast") return { ok: false as const, error: { message: "Please wait a moment and try again.", code: TOO_SOON } };
  await logAppEvent(null, "auth.bot_blocked", "email", null, { reason, purpose });
  return asIfSent;
}

/** A new token for a tab that has been open for a long time (see useFormGuard). */
export async function newPageToken(): Promise<string> {
  return makePageToken();
}

/**
 * Step 1 of sign-up: validate the details and email a 6-digit code. No account is created yet.
 * An email that already has an account gets the same response and a code that signs them in
 * to it, so this form can't be used to find out who's signed up. Someone who came from
 * "Sign in" has already typed a code for this address, so they aren't asked for another.
 */
export async function signUp(_: ActionState<{ email: string }>, form: FormData): Promise<ActionState<{ email: string }>> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return { ok: false, error: { message: "Please fix the highlighted fields." }, fieldErrors: fieldErrorsOf(parsed.error.issues) };
  }
  const { email, fullName } = parsed.data;
  const problem = crossFieldProblem(parsed.data);
  if (problem) return { ok: false, error: { message: "Please fix the highlighted fields." }, fieldErrors: problem };
  if ((await verifiedEmail()) === email) return finishSignUp(parsed.data);
  const held = await holdBots(Object.fromEntries(form), "signup", { ok: true as const, data: { email } });
  if (held) return held;
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: SETUP_ERROR };

  // An existing account's owner isn't greeted by a name a stranger may have typed.
  const sent = await sendEmailCode({ email, purpose: "signup", name: existing?.confirmed ? null : fullName, mixup: existing?.confirmed ? "has_account" : null });
  return codeOnItsWay(sent) ? { ok: true, data: { email } } : { ok: false, error: sent.error };
}

/**
 * Step 2 of sign-up: check the code, then create the account (already
 * confirmed), sign in and record the agreement. The role comes from THIS request,
 * so only the person holding the inbox decides it. If they already have an
 * account, the same code signs them in to it, unchanged.
 */
export async function verifySignup(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: { message: "Something in your details changed. Go back and check them." } };
  const code = normalizeCode(form.get("code"));
  if (!code) return { ok: false, error: { message: `Enter the ${CODE_LENGTH}-digit code from the email.` } };
  const d = parsed.data;
  if (crossFieldProblem(d)) return { ok: false, error: { message: "Something in your details changed. Go back and check them." } };

  const check = await checkEmailCode(d.email, "signup", code);
  if (check === "error") return { ok: false, error: SETUP_ERROR };
  if (check !== "ok") return { ok: false, error: { message: CODE_MESSAGES[check], code: check.toUpperCase() } };
  return finishSignUp(d);
}

/** Creates the account and signs in. Only call once this person has proven they hold the inbox. */
async function finishSignUp(d: SignUp): Promise<{ ok: false; error: ActionError }> {
  const { role, fullName, email } = d;
  const admin = serviceOrNull();
  const existing = await findAuthUser(email);
  if (!admin || existing === "error") return { ok: false, error: SETUP_ERROR };
  if (existing?.confirmed) {
    // They signed up again instead of signing in. The inbox is proven, so let them in; nothing about the account changes.
    await clearEmailCode(email, "signup");
    await forgetVerifiedEmail();
    if (!(await startSession(email, { next: "/dashboard", log: SIGNED_IN }))) return { ok: false, error: { message: "We couldn’t sign you in just now. Please ask for a new code." } };
    await logAppEvent(existing.id, "auth.sign_in", "profile", existing.id, { method: "code" });
    redirect("/dashboard");
  }
  if (existing) {
    // A leftover never-verified account (from the old link flow). Nobody could
    // ever sign in to it, so replace it with the one this person just verified.
    const { error } = await admin.auth.admin.deleteUser(existing.id);
    if (error) {
      console.error("[auth] could not remove unverified user:", error.message);
      return { ok: false, error: { message: "We couldn’t create your account. Please try again." } };
    }
  }

  const { error: createErr } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { role, full_name: fullName, ...(d.role === "family" && d.invitedChild ? { invited_child: d.invitedChild } : {}) },
  });
  if (createErr) {
    console.error("[auth] createUser failed:", createErr.message);
    const msg = /already|exists|registered/i.test(createErr.message) ? EXISTS : "We couldn’t create your account. Please try again.";
    return { ok: false, error: { message: msg } };
  }
  await clearEmailCode(email, "signup");
  await forgetVerifiedEmail();

  const supabase = await startSession(email, {
    next: "/onboarding",
    newAccount: d.role === "student" ? { role: d.role, fullName: d.fullName, guardianName: d.guardianName, guardianEmail: d.guardianEmail } : { role: d.role },
  });
  if (!supabase) redirect("/login?created=1");
  await startAccount(supabase, d);
  redirect("/onboarding");
}

/**
 * Signs this browser in to an account whose inbox was just proven with a code.
 * A one-time token is made and spent on the server; it is never emailed or shown.
 * If Supabase turns the server away, this redirects and the browser finishes: `after`
 * is what the caller does once signed in, for the browser's turn to do instead.
 */
const SIGNED_IN = { action: "auth.sign_in", target: "profile", data: { method: "code" } };
async function startSession(email: string, after: Pick<HandOff, "next" | "log" | "newAccount">) {
  const admin = serviceOrNull();
  if (!admin) return null;
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) {
    console.error("[auth] could not start a session:", error?.message);
    return null;
  }
  const supabase = await createClient();
  const adminHere = await adminOnThisBrowser();
  const userId = data.user.id;
  const token = { userId, tokenHash: data.properties.hashed_token, type: "magiclink" as const };
  const redeemed = await redeemToken(supabase, token);
  if (redeemed === "refused") await handOff({ ...token, ...after, ...(adminHere ? { pair: { adminId: adminHere, tutorId: userId } } : {}) });
  if (redeemed !== "ok") return null;
  if (adminHere) await rememberTutor(adminHere, userId);
  await recordSignInDevice(userId);
  return supabase;
}

/** "Use a different email" for someone who already typed a code for this one. */
export async function useAnotherEmail() {
  await forgetVerifiedEmail();
  redirect("/signup");
}

const CODE_RESENT = { ok: true as const, message: "A new code is on its way." };

/** "Send a new code" on step 2 of sign-up, sign-in or password reset. */
export async function resendCode(input: { email: string; purpose: CodePurpose; name?: string; pageToken?: string }): Promise<ActionState> {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) return { ok: false, error: { message: "Please enter a valid email address." } };
  const purpose: CodePurpose = input.purpose === "reset" || input.purpose === "signin" ? input.purpose : "signup";
  // Only the token here, so someone the first form refused by mistake gets a code this way.
  const held = await holdBots({ [PAGE_TOKEN]: input.pageToken, [TOUCHED]: "1", [TRAP]: "" }, purpose, CODE_RESENT);
  if (held) return held;
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: SETUP_ERROR };
  const mixup = purpose === "signup" && existing?.confirmed ? "has_account" : purpose === "signin" && !existing ? "new_here" : null;
  const sent = await sendEmailCode({
    email,
    purpose,
    name: purpose === "signup" && !mixup ? input.name : null,
    deliver: purpose !== "reset" || Boolean(existing),
    mixup,
  });
  if (!sent.ok) return { ok: false, error: sent.error };
  return CODE_RESENT;
}

/**
 * Sign in, step 1: email a code. Always a working one: someone new who picked "Sign in"
 * by mistake goes on to create their account. The page responds the same either way.
 */
export async function requestSignInCode(_: ActionState<{ email: string }>, form: FormData): Promise<ActionState<{ email: string }>> {
  const parsed = emailAddress.safeParse(form.get("email") ?? "");
  if (!parsed.success) return { ok: false, error: { message: "Please enter a valid email address." }, data: { email: String(form.get("email") ?? "") } };
  const email = parsed.data;
  const held = await holdBots(Object.fromEntries(form), "signin", { ok: true as const, data: { email } });
  if (held) return held;
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: SETUP_ERROR, data: { email } };
  const sent = await sendEmailCode({ email, purpose: "signin", mixup: existing ? null : "new_here" });
  return codeOnItsWay(sent) ? { ok: true, data: { email } } : { ok: false, error: sent.error, data: { email } };
}

/** Sign in, step 2: check the code. */
export async function signInWithCode(_: ActionState, form: FormData): Promise<ActionState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const code = normalizeCode(form.get("code"));
  if (!code) return { ok: false, error: { message: `Enter the ${CODE_LENGTH}-digit code from the email.`, code: "BAD_CODE" } };
  const check = await checkEmailCode(email, "signin", code);
  if (check === "error") return { ok: false, error: SETUP_ERROR };
  if (check !== "ok") {
    await logAppEvent(null, "auth.sign_in_failed", "profile", null, { email, method: "code" });
    return { ok: false, error: { message: CODE_MESSAGES[check], code: check.toUpperCase() } };
  }
  const admin = serviceOrNull();
  const user = await findAuthUser(email);
  if (!admin || user === "error") return { ok: false, error: SETUP_ERROR };
  // Spent before the session starts, so one code is one sign-in.
  await clearEmailCode(email, "signin");
  if (!user) {
    // New here. Their inbox is proven, so all that's left is who they are: no second code.
    await rememberVerifiedEmail(email);
    redirect(form.get("add") === "tutor" ? "/signup?role=tutor&add=tutor" : "/signup");
  }
  // The code proves the inbox, which also confirms any old never-verified account.
  if (!user.confirmed) await admin.auth.admin.updateUserById(user.id, { email_confirm: true });
  const supabase = await startSession(email, { next: safeNext(form.get("next")), log: SIGNED_IN });
  if (!supabase) return { ok: false, error: { message: "We couldn’t sign you in just now. Please ask for a new code." } };
  await logAppEvent(user.id, "auth.sign_in", "profile", user.id, { method: "code" });
  redirect(safeNext(form.get("next")));
}

export async function signIn(_: ActionState<{ email: string }>, form: FormData): Promise<ActionState<{ email: string }>> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { ok: false, error: { message: "Enter your email and password." }, data: { email } };
  const supabase = await createClient();
  const adminHere = await adminOnThisBrowser();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword({ email, password });
  // Not a wrong password: Supabase turned our server away before checking it.
  if (serverRefused(error)) return { ok: false, error: { message: "Password sign-in is busy right now. Use a code instead, or try again in a few minutes." }, data: { email } };
  await logAppEvent(signedIn?.user?.id ?? null, error ? "auth.sign_in_failed" : "auth.sign_in", "profile", signedIn?.user?.id ?? null, error ? { email } : {});
  if (error) {
    const msg = /not confirmed/i.test(error.message)
      ? "This email was never verified. Sign up again with the same email to get a code."
      : /rate limit/i.test(error.message)
        ? "Too many attempts. Please wait a few minutes."
        : "That email and password don’t match. If you’re new or never set a password, use a code instead.";
    return { ok: false, error: { message: msg }, data: { email } };
  }
  if (adminHere) await rememberTutor(adminHere, signedIn.user.id);
  await recordSignInDevice(signedIn.user.id);
  redirect(safeNext(form.get("next")));
}

/** Step 1 of a password reset: email a code. Responds the same whether or not the account exists. */
export async function requestPasswordReset(_: ActionState<{ email: string }>, form: FormData): Promise<ActionState<{ email: string }>> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) return { ok: false, error: { message: "Please enter a valid email address." } };
  const held = await holdBots(Object.fromEntries(form), "reset", { ok: true as const, data: { email } });
  if (held) return held;
  const existing = await findAuthUser(email);
  if (existing === "error") return { ok: false, error: SETUP_ERROR };
  // A code is issued either way so rate limits (and timing of errors) don't reveal who has an account.
  const sent = await sendEmailCode({ email, purpose: "reset", deliver: Boolean(existing) });
  return codeOnItsWay(sent) ? { ok: true, data: { email } } : { ok: false, error: sent.error };
}

/** Step 2 of a password reset: check the code, set the new password, sign out other devices, sign in here. */
export async function resetPasswordWithCode(_: ActionState, form: FormData): Promise<ActionState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const code = normalizeCode(form.get("code"));
  if (!code) return { ok: false, error: { message: `Enter the ${CODE_LENGTH}-digit code from the email.`, code: "BAD_CODE" } };
  const pw = passwordRule.safeParse(password);
  if (!pw.success) return { ok: false, error: { message: pw.error.issues[0].message } };
  if (password !== confirm) return { ok: false, error: { message: "The two passwords don’t match." } };
  if (await isLeakedPassword(password)) return { ok: false, error: { message: LEAKED_PASSWORD_MESSAGE } };

  const check = await checkEmailCode(email, "reset", code);
  if (check === "error") return { ok: false, error: SETUP_ERROR };
  if (check !== "ok") return { ok: false, error: { message: CODE_MESSAGES[check], code: check.toUpperCase() } };

  const admin = serviceOrNull();
  const user = await findAuthUser(email);
  if (!admin || user === "error") return { ok: false, error: SETUP_ERROR };
  if (!user) return { ok: false, error: { message: CODE_MESSAGES.invalid, code: "INVALID" } };

  // Proving the inbox also confirms the email for any old never-verified account.
  const { error } = await admin.auth.admin.updateUserById(user.id, { password, email_confirm: true });
  if (error) {
    console.error("[auth] password reset failed:", error.message);
    return { ok: false, error: { message: /password/i.test(error.message) ? error.message : "We couldn’t update your password. Please try again." } };
  }
  await clearEmailCode(email, "reset");
  await logAppEvent(user.id, "auth.password_reset", "profile", user.id);
  const { error: revokeErr } = await admin.rpc("revoke_user_sessions", { p_user: user.id });
  if (revokeErr) console.error("[auth] could not sign out other devices:", revokeErr.message);
  await endEarlierLinks(user.id);

  const supabase = await createClient();
  const { data: signedIn, error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
  if (signInErr) redirect("/login?password=updated");
  await recordSignInDevice(signedIn.user.id);
  redirect("/dashboard?password=updated");
}

export async function updatePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const check = passwordRule.safeParse(password);
  if (!check.success) return { ok: false, error: { message: check.error.issues[0].message } };
  if (password !== confirm) return { ok: false, error: { message: "The two passwords don't match." } };
  if (await isLeakedPassword(password)) return { ok: false, error: { message: LEAKED_PASSWORD_MESSAGE } };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: { message: "Your session expired. Use “Forgot password?” to get a new code." } };
  redirect("/dashboard?password=updated");
}

/** Signs this account out on every device (e.g. after using a shared computer). */
export async function signOutEverywhere() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) await logAppEvent(data.user.id, "auth.sign_out_everywhere", "profile", data.user.id);
  if (data.user) await supabase.rpc("forget_push_devices");
  (await cookies()).delete(PUSH_COOKIE);
  if (data.user) await endEarlierLinks(data.user.id);
  await forgetSwitch();
  await supabase.auth.signOut({ scope: "global" });
  redirect("/login?signedout=everywhere");
}

export async function signOut() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) await logAppEvent(data.user.id, "auth.sign_out", "profile", data.user.id);
  // Stop this device's notifications: the next person to use it shouldn't see them.
  const jar = await cookies();
  const pushId = jar.get(PUSH_COOKIE)?.value;
  if (data.user && pushId && /^[0-9a-f-]{36}$/.test(pushId)) await supabase.from("push_subscriptions").delete().eq("id", pushId);
  jar.delete(PUSH_COOKIE);
  await forgetSwitch();
  await supabase.auth.signOut();
  redirect("/");
}
