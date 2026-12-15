/** Pure rules for admin sessions, kept separate so they can be unit-tested. */

export type AdminSessionState =
  /** No one is signed in. */
  | "signed_out"
  /** Signed in, but the account isn't an admin. */
  | "not_admin"
  /** An admin account, but this browser hasn't entered the admin password (or its 12 hours are up). */
  | "locked"
  | "ok";

/**
 * The console opens only for an admin account (the role the database's
 * private.is_admin() checks) on a browser that entered the admin password.
 */
export function adminSessionState(input: { role: string | null; unlocked?: boolean }): AdminSessionState {
  if (input.role === null) return "signed_out";
  if (input.role !== "admin") return "not_admin";
  return input.unlocked ? "ok" : "locked";
}

/** Normalizes an email for comparison: trimmed and lower-case. */
export function normalizeEmail(email: unknown): string {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * The program's admin email. ADMIN_EMAIL can override it per deployment; the
 * default is the program's own account. Comma-separated values allow more than one.
 */
export function adminEmails(env: string | undefined = process.env.ADMIN_EMAIL): string[] {
  const list = (env ?? "").split(",").map(normalizeEmail).filter(Boolean);
  return list.length ? list : ["smartcrickai@gmail.com"];
}

export function isAdminEmail(email: unknown, env?: string): boolean {
  const e = normalizeEmail(email);
  return e !== "" && adminEmails(env).includes(e);
}
