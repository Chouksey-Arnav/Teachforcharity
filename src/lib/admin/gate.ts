import "server-only";
import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * The admin console's lock: one shared admin password, checked on the server.
 *
 * Where the password comes from, first match wins:
 * 1. ADMIN_PASSWORD: the password itself, set as a server-only environment
 *    variable on Vercel. Easiest to change: edit it there and redeploy.
 * 2. ADMIN_PASSWORD_HASH: a salted scrypt hash (`npm run admin:hash`), for a
 *    deployment that would rather not store the password itself anywhere.
 * 3. The built-in hash below.
 * The password is never in the repository or in anything sent to a browser.
 *
 * The repository is public, so anyone can read the built-in hash below and
 * try to guess that password offline. Set ADMIN_PASSWORD (or
 * ADMIN_PASSWORD_HASH) to a long password of your own before real student
 * data is in the system.
 *
 * A correct password earns a signed, httpOnly cookie that lasts 30 days and
 * renews itself while the console is in use (src/lib/supabase/proxy.ts), so
 * the admin signs in once per browser rather than once a day. Every admin
 * page and admin action checks that cookie on the server, and also that the
 * Supabase session belongs to an admin, so the database's own rules
 * (private.is_admin()) still apply to every query.
 */

/** scrypt$N$r$p$salt$hash, all base64url. */
const BUILT_IN_HASH = "scrypt$32768$8$1$xt-lihnkPmWz-WvNSfNNmQ$GOkuU1fecEe6x0n_nU9ltsTYWYOXXAVbXhl1kMuB890";

export const ADMIN_COOKIE = "tfac_admin";
export const ADMIN_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // seconds: 30 days
/** How the console cookie is stored: never readable from page scripts, only sent over HTTPS in production, never on cross-site requests that change things. */
export function adminCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: ADMIN_COOKIE_MAX_AGE,
  };
}
/** Re-issue the cookie (another 30 days) once it is this old, so a console used regularly never times out. */
export const ADMIN_COOKIE_RENEW_AFTER = 24 * 60 * 60; // seconds: 1 day

export function adminPasswordHash(env: string | undefined = process.env.ADMIN_PASSWORD_HASH): string {
  const v = env?.trim();
  return v ? v : BUILT_IN_HASH;
}

/** The ADMIN_PASSWORD environment variable, if set. Surrounding spaces from a copy and paste are ignored. */
export function adminPlainPassword(env: string | undefined = process.env.ADMIN_PASSWORD): string | null {
  const v = env?.trim().normalize("NFKC");
  return v ? v : null;
}

/** Which setting holds the admin password, for the console's health check. Never the password itself. */
export function adminPasswordSource(): { source: "env" | "hash" | "built_in"; length?: number } {
  const plain = adminPlainPassword();
  if (plain) return { source: "env", length: [...plain].length };
  return process.env.ADMIN_PASSWORD_HASH?.trim() ? { source: "hash" } : { source: "built_in" };
}

/**
 * What the console cookie is tied to: changing the password, or where it comes
 * from, signs every console session out. Only a digest goes into the cookie.
 */
export function adminPasswordIdentity(plain: string | null = adminPlainPassword()): string {
  return plain ? "env:" + createHash("sha256").update("tfac-admin:" + plain).digest("base64url") : adminPasswordHash();
}

/** Checks a typed password against ADMIN_PASSWORD if set, otherwise against the hash. */
export function checkAdminPassword(password: unknown, plain: string | null = adminPlainPassword()): boolean {
  if (plain === null) return verifyAdminPassword(password);
  if (typeof password !== "string" || password.length === 0 || password.length > 200) return false;
  // Compare fixed-length digests so the time taken says nothing about the password.
  const a = createHash("sha256").update(password.normalize("NFKC")).digest();
  const b = createHash("sha256").update(plain).digest();
  return timingSafeEqual(a, b);
}

/** Makes a hash in the format above. Used by `npm run admin:hash` and tests. */
export function hashAdminPassword(password: string, salt: Buffer, N = 32768, r = 8, p = 1): string {
  const h = scryptSync(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 128 * N * r * 2 });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64url")}$${h.toString("base64url")}`;
}

/** Constant-time check of a password against a stored hash. A malformed hash never matches. */
export function verifyAdminPassword(password: unknown, stored: string = adminPasswordHash()): boolean {
  if (typeof password !== "string" || password.length === 0 || password.length > 200) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isInteger) || N < 16384 || N > 1048576 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  const salt = Buffer.from(parts[4], "base64url");
  const want = Buffer.from(parts[5], "base64url");
  if (salt.length < 8 || want.length < 16) return false;
  let got: Buffer;
  try {
    got = scryptSync(password.normalize("NFKC"), salt, want.length, { N, r, p, maxmem: 128 * N * r * 2 });
  } catch {
    return false;
  }
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * The key that signs admin cookies. ADMIN_SESSION_SECRET if set; otherwise
 * derived from the service-role key (already secret, already on the server).
 * Changing either signs everyone out of the console.
 */
export function adminCookieKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const own = env.ADMIN_SESSION_SECRET?.trim();
  if (own && own.length >= 32) return Buffer.from(own);
  const svc = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!svc) return null;
  return createHmac("sha256", svc).update("tfac admin cookie v1").digest();
}

function sign(key: Buffer, body: string): string {
  return createHmac("sha256", key).update(body).digest("base64url");
}

/** Ties a cookie to the current admin password without revealing anything about it. */
function passwordMark(key: Buffer, hash: string): string {
  return createHmac("sha256", key).update(hash).digest("base64url").slice(0, 12);
}

/**
 * Cookie value: v1.<userId>.<expires unix seconds>.<hash version>.<signature>.
 * The hash version ties the cookie to the current password: changing
 * ADMIN_PASSWORD_HASH signs every console session out.
 */
export function makeAdminCookie(userId: string, key: Buffer, now = Date.now(), hash = adminPasswordIdentity()): string {
  const exp = Math.floor(now / 1000) + ADMIN_COOKIE_MAX_AGE;
  const hv = passwordMark(key, hash);
  const body = `v1.${userId}.${exp}.${hv}`;
  return `${body}.${sign(key, body)}`;
}

/** True when a cookie that is otherwise valid was issued long enough ago to renew. */
export function adminCookieDueForRenewal(value: string, now = Date.now()): boolean {
  const exp = Number(value.split(".")[2]);
  if (!Number.isInteger(exp)) return false;
  const issued = exp - ADMIN_COOKIE_MAX_AGE;
  return Math.floor(now / 1000) - issued >= ADMIN_COOKIE_RENEW_AFTER;
}

/** The user id a valid, unexpired cookie was issued to, or null. */
export function readAdminCookie(value: string | undefined, key: Buffer | null, now = Date.now(), hash = adminPasswordIdentity()): string | null {
  if (!value || !key) return null;
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") return null;
  const [, userId, expRaw, hv, sig] = parts;
  const body = parts.slice(0, 4).join(".");
  const want = Buffer.from(sign(key, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp * 1000 <= now) return null;
  if (hv !== passwordMark(key, hash)) return null;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return userId;
}

/**
 * Remembers which tutor account shares this browser with the admin console, so
 * one tap switches between them (src/lib/admin/switch.ts). Written only when
 * the same browser has just proved it holds both. Stored like ADMIN_COOKIE.
 */
export const LINK_COOKIE = "tfac_switch";

export interface AccountLink {
  adminId: string;
  tutorId: string;
  /** When both were proved, in unix seconds. Kept through renewals: "sign out everywhere" ends links made before it. */
  linkedAt: number;
}

/** Cookie value: s1.<adminId>.<tutorId>.<linked at>.<expires>.<password mark>.<signature>. */
export function makeLinkCookie(link: AccountLink, key: Buffer, now = Date.now(), hash = adminPasswordIdentity()): string {
  const exp = Math.floor(now / 1000) + ADMIN_COOKIE_MAX_AGE;
  const body = `s1.${link.adminId}.${link.tutorId}.${link.linkedAt}.${exp}.${passwordMark(key, hash)}`;
  return `${body}.${sign(key, body)}`;
}

/** The two accounts a valid, unexpired link cookie joins, or null. */
export function readLinkCookie(value: string | undefined, key: Buffer | null, now = Date.now(), hash = adminPasswordIdentity()): AccountLink | null {
  if (!value || !key) return null;
  const parts = value.split(".");
  if (parts.length !== 7 || parts[0] !== "s1") return null;
  const [, adminId, tutorId, linkedRaw, expRaw, mark, sig] = parts;
  const want = Buffer.from(sign(key, parts.slice(0, 6).join(".")));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const [linkedAt, exp] = [Number(linkedRaw), Number(expRaw)];
  if (!Number.isInteger(linkedAt) || !Number.isInteger(exp) || exp * 1000 <= now) return null;
  if (mark !== passwordMark(key, hash)) return null;
  return { adminId, tutorId, linkedAt };
}
