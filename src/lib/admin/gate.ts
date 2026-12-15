import "server-only";
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * The admin console's lock: one shared admin password, checked on the server.
 *
 * Only a salted scrypt hash of the password lives in the code. The plain text
 * is never in the repository or in anything sent to a browser. A deployment
 * can replace the built-in password with its own by setting
 * ADMIN_PASSWORD_HASH (make one with `npm run admin:hash`).
 *
 * The repository is public, so anyone can read the hash below and try to
 * guess the password offline. scrypt makes each guess slow, but a short,
 * guessable password still falls. Set ADMIN_PASSWORD_HASH to the hash of a
 * long random password before real student data is in the system.
 *
 * A correct password earns a signed, httpOnly cookie (12 hours). Every admin
 * page and admin action checks that cookie on the server, and also that the
 * Supabase session belongs to an admin, so the database's own rules
 * (private.is_admin()) still apply to every query.
 */

/** scrypt$N$r$p$salt$hash, all base64url. */
const BUILT_IN_HASH = "scrypt$32768$8$1$xt-lihnkPmWz-WvNSfNNmQ$GOkuU1fecEe6x0n_nU9ltsTYWYOXXAVbXhl1kMuB890";

export const ADMIN_COOKIE = "tfac_admin";
export const ADMIN_COOKIE_MAX_AGE = 12 * 60 * 60; // seconds

export function adminPasswordHash(env: string | undefined = process.env.ADMIN_PASSWORD_HASH): string {
  const v = env?.trim();
  return v ? v : BUILT_IN_HASH;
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

/**
 * Cookie value: v1.<userId>.<expires unix seconds>.<hash version>.<signature>.
 * The hash version ties the cookie to the current password: changing
 * ADMIN_PASSWORD_HASH signs every console session out.
 */
export function makeAdminCookie(userId: string, key: Buffer, now = Date.now(), hash = adminPasswordHash()): string {
  const exp = Math.floor(now / 1000) + ADMIN_COOKIE_MAX_AGE;
  const hv = createHmac("sha256", key).update(hash).digest("base64url").slice(0, 12);
  const body = `v1.${userId}.${exp}.${hv}`;
  return `${body}.${sign(key, body)}`;
}

/** The user id a valid, unexpired cookie was issued to, or null. */
export function readAdminCookie(value: string | undefined, key: Buffer | null, now = Date.now(), hash = adminPasswordHash()): string | null {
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
  if (hv !== createHmac("sha256", key).update(hash).digest("base64url").slice(0, 12)) return null;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return userId;
}
