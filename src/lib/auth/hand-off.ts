import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { createClient } from "../supabase/server";

/**
 * Finishing a sign-in from the person's own browser when Supabase refuses our server.
 *
 * Every sign-in here ends with the server spending a one-time token at Supabase
 * (/auth/v1/verify). Supabase limits that by IP address, and Vercel's outgoing
 * addresses are shared with other sites, so strangers' traffic can get ours refused
 * for minutes on end: on 31 December 2026 nobody could sign in with a code, sign up
 * or open the admin console. The refusal comes from Cloudflare as an HTML page, which
 * the Supabase library reports as "Unexpected token '<'".
 *
 * So when the server is refused, the unspent token goes to /signing-in, where the
 * browser spends it from the person's own address, then finishHandOff() does what the
 * server would have done next. This cookie carries both. It is signed, so a browser
 * can't invent one (`console` opens the admin console), httpOnly, and lasts 5 minutes.
 * The token gives the browser nothing extra: it is about to hold that session anyway.
 */
export const HAND_OFF_COOKIE = "tfac_hand_off";
export const HAND_OFF_MINUTES = 5;
export const HAND_OFF_PATH = "/signing-in";

/** What a new account still needs once it is signed in (src/lib/auth/start-account.ts). */
export type NewAccount = { role: "student"; fullName: string; guardianName: string; guardianEmail: string } | { role: "family" | "tutor" };

export interface HandOff {
  userId: string;
  tokenHash: string;
  type: "email" | "magiclink";
  /** Where to go once signed in. Already checked to be on this site. */
  next: string;
  /** Activity log entry to write, as the server would have. */
  log?: { action: string; target: string; data?: Record<string, string> };
  /** The admin password was just entered: open the console too. */
  console?: boolean;
  /** This browser has just proved both of these accounts: remember the pair (src/lib/admin/switch.ts). */
  pair?: { adminId: string; tutorId: string };
  newAccount?: NewAccount;
  /** Access token of the session being switched away from, to close it. */
  leaving?: string;
}

const sign = (body: string, key: string) => createHmac("sha256", `tfac-hand-off:${key}`).update(body).digest("base64url");

/** Cookie value: <details, base64url>.<expires unix seconds>.<signature>. */
export function makeHandOff(h: HandOff, key: string, now = Date.now()): string {
  const body = `${Buffer.from(JSON.stringify(h)).toString("base64url")}.${Math.floor(now / 1000) + HAND_OFF_MINUTES * 60}`;
  return `${body}.${sign(body, key)}`;
}

/** The details in a valid, unexpired cookie, or null. */
export function readHandOff(value: string | undefined, key: string | undefined, now = Date.now()): HandOff | null {
  if (!value || !key) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const want = Buffer.from(sign(`${parts[0]}.${parts[1]}`, key));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || exp * 1000 <= now) return null;
  return JSON.parse(Buffer.from(parts[0], "base64url").toString()) as HandOff;
}

export async function currentHandOff(): Promise<HandOff | null> {
  return readHandOff((await cookies()).get(HAND_OFF_COOKIE)?.value, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function forgetHandOff() {
  (await cookies()).delete(HAND_OFF_COOKIE);
}

/** Passes the sign-in to the browser. Redirects, so call it outside any try block. */
export async function handOff(h: HandOff): Promise<never> {
  (await cookies()).set(HAND_OFF_COOKIE, makeHandOff(h, process.env.SUPABASE_SERVICE_ROLE_KEY!), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: HAND_OFF_MINUTES * 60,
  });
  redirect(HAND_OFF_PATH);
}

/**
 * Was our server turned away before Supabase looked at the request? True for a rate
 * limit, an answer that isn't JSON (Cloudflare's page) or no answer. False when
 * Supabase itself said no (a spent or wrong token), which a browser couldn't fix.
 */
export function serverRefused(error: { name?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  return error.status === 429 || error.name === "AuthUnknownError" || error.name === "AuthRetryableFetchError";
}

/** Spends a one-time token on the server. "refused" means it is unspent and worth handing off. */
export async function redeemToken(supabase: Awaited<ReturnType<typeof createClient>>, h: Pick<HandOff, "userId" | "tokenHash" | "type">): Promise<"ok" | "refused" | "failed"> {
  const { data, error } = await supabase.auth.verifyOtp({ type: h.type, token_hash: h.tokenHash });
  if (!error && data.user?.id === h.userId) return "ok";
  const refused = serverRefused(error);
  console.error(refused ? "[auth] Supabase turned our server away, so the browser will finish this sign-in:" : "[auth] could not spend a sign-in token:", error?.message);
  return refused ? "refused" : "failed";
}
