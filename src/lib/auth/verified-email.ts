import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * Someone new used "Sign in" instead of "Register" and typed the code we
 * emailed. Their inbox is proven, so sign-up mustn't ask for a second code: this
 * signed, httpOnly cookie carries the proof to the sign-up form for 30 minutes.
 * It can only create an account for that one address, and it is spent when it does.
 */
export const VERIFIED_EMAIL_COOKIE = "tfac_verified_email";
export const VERIFIED_EMAIL_MINUTES = 30;

const sign = (body: string, key: string) => createHmac("sha256", `tfac-verified-email:${key}`).update(body).digest("base64url");

/** Cookie value: <email, base64url>.<expires unix seconds>.<signature>. */
export function makeVerifiedEmail(email: string, key: string, now = Date.now()): string {
  const body = `${Buffer.from(email.trim().toLowerCase()).toString("base64url")}.${Math.floor(now / 1000) + VERIFIED_EMAIL_MINUTES * 60}`;
  return `${body}.${sign(body, key)}`;
}

/** The address a valid, unexpired cookie proves, or null. */
export function readVerifiedEmail(value: string | undefined, key: string | undefined, now = Date.now()): string | null {
  if (!value || !key) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const want = Buffer.from(sign(`${parts[0]}.${parts[1]}`, key));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || exp * 1000 <= now) return null;
  return Buffer.from(parts[0], "base64url").toString();
}

export async function rememberVerifiedEmail(email: string) {
  (await cookies()).set(VERIFIED_EMAIL_COOKIE, makeVerifiedEmail(email, process.env.SUPABASE_SERVICE_ROLE_KEY!), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: VERIFIED_EMAIL_MINUTES * 60,
  });
}

export async function verifiedEmail(): Promise<string | null> {
  return readVerifiedEmail((await cookies()).get(VERIFIED_EMAIL_COOKIE)?.value, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function forgetVerifiedEmail() {
  (await cookies()).delete(VERIFIED_EMAIL_COOKIE);
}
