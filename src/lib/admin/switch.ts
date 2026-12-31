import "server-only";
import { cookies } from "next/headers";
import { createClient } from "../supabase/server";
import { createServiceClient } from "../supabase/admin";
import { handOff, redeemToken } from "../auth/hand-off";
import { ADMIN_COOKIE, LINK_COOKIE, adminCookieKey, adminCookieOptions, makeLinkCookie, readAdminCookie, readLinkCookie, type AccountLink } from "./gate";

/**
 * One person, two accounts: a tutor who also runs the admin console switches
 * between them with one tap.
 *
 * They stay two accounts on purpose. A tutor's pages show whatever the database
 * lets that account read, and an admin can read everything, so one account with
 * both roles would fill the tutor dashboard with everyone's lessons and messages.
 *
 * The browser earns the switch by proving both accounts: either the admin
 * password is entered while signed in as the tutor, or the tutor signs in while
 * the console is open. That pair goes into a signed, httpOnly cookie. It ends
 * when either side signs out here, when the admin password changes, or after 30
 * days without the console. Knowing the admin password alone never opens
 * anyone's tutor account.
 */

/** The account this browser is signed in to, or null. */
export async function signedInUserId(): Promise<string | null> {
  const { data } = await (await createClient()).auth.getClaims();
  return data?.claims?.sub ?? null;
}

/** The admin account, if this browser is in the unlocked console right now. */
export async function adminOnThisBrowser(): Promise<string | null> {
  const owner = readAdminCookie((await cookies()).get(ADMIN_COOKIE)?.value, adminCookieKey());
  return owner && owner === (await signedInUserId()) ? owner : null;
}

async function currentLink(): Promise<AccountLink | null> {
  return readLinkCookie((await cookies()).get(LINK_COOKIE)?.value, adminCookieKey());
}

/** Is there a one-tap switch from this account to the other one? */
export async function canSwitchFrom(userId: string, side: "tutor" | "admin"): Promise<boolean> {
  const link = await currentLink();
  return !!link && (side === "tutor" ? link.tutorId : link.adminId) === userId;
}

/** Has this browser still got the admin password on record for the linked admin account? */
export async function consoleStillUnlocked(): Promise<boolean> {
  const link = await currentLink();
  return !!link && readAdminCookie((await cookies()).get(ADMIN_COOKIE)?.value, adminCookieKey()) === link.adminId;
}

/** What the activity log says about a switch to each side. */
export const SWITCH_LOG = { admin: { action: "admin.switch_in", target: "admin" }, tutor: { action: "admin.switch_out", target: "profile" } } as const;

/** An account's email, role and sign-out mark. The service key can't read profiles itself, so the role comes from a database function. */
async function lookUp(db: NonNullable<ReturnType<typeof createServiceClient>>, userId: string) {
  const { data } = await db.auth.admin.getUserById(userId);
  const email = data?.user?.email;
  if (!email) return null;
  const { data: role, error } = await db.rpc("admin_signin_role", { p_email: email });
  if (error) console.error("[switch] could not look up the account:", error.message);
  return { email, role, validAfter: Number(data.user?.app_metadata?.switch_valid_after ?? 0) };
}

/** Call only when this browser has just proved both accounts. Does nothing unless the second is a tutor. */
export async function rememberTutor(adminId: string, tutorId: string | null) {
  const key = adminCookieKey();
  const db = createServiceClient();
  if (!key || !db || !tutorId || tutorId === adminId) return;
  if ((await lookUp(db, tutorId))?.role !== "tutor") return;
  const link = { adminId, tutorId, linkedAt: Math.floor(Date.now() / 1000) };
  (await cookies()).set(LINK_COOKIE, makeLinkCookie(link, key), adminCookieOptions());
}

/** Signing out of either account signs this browser out of both. */
export async function forgetSwitch() {
  const jar = await cookies();
  jar.delete(ADMIN_COOKIE);
  jar.delete(LINK_COOKIE);
}

/** "Sign out everywhere" and password resets also end switches other browsers remember for this account. */
export async function endEarlierLinks(userId: string) {
  const { error } = (await createServiceClient()?.auth.admin.updateUserById(userId, { app_metadata: { switch_valid_after: Math.floor(Date.now() / 1000) } })) ?? {};
  if (error) console.error("[switch] could not end earlier links:", error.message);
}

/**
 * Swaps this browser's session to the other account in the link. Returns the
 * account switched to, or null if it can't (the caller then falls back to the
 * normal sign-in for that side). The current session is only given up once the
 * new one works. If Supabase turns the server away, this redirects and the
 * browser finishes the switch, then goes to `next`.
 */
export async function switchAccount(to: "tutor" | "admin", next: string): Promise<string | null> {
  const link = await currentLink();
  const db = createServiceClient();
  if (!link || !db) return null;
  const [from, target] = to === "admin" ? [link.tutorId, link.adminId] : [link.adminId, link.tutorId];
  // Leaving or entering the console, this browser must hold the console cookie the password earned.
  if ((await signedInUserId()) !== from || !(await consoleStillUnlocked())) return null;

  // "Sign out everywhere" on either account ends the link, whichever side this browser is on.
  const [account, leaving] = await Promise.all([lookUp(db, target), lookUp(db, from)]);
  if (!account || !leaving || account.role !== to || Math.max(account.validAfter, leaving.validAfter) >= link.linkedAt) return null;

  const supabase = await createClient();
  const { data: old } = await supabase.auth.getSession();
  const { data: made, error: linkErr } = await db.auth.admin.generateLink({ type: "magiclink", email: account.email });
  if (linkErr || !made.properties?.hashed_token) {
    console.error("[switch] could not make a sign-in token:", linkErr?.message);
    return null;
  }
  const token = { userId: target, tokenHash: made.properties.hashed_token, type: "email" as const };
  const redeemed = await redeemToken(supabase, token);
  if (redeemed === "refused") await handOff({ ...token, next, log: SWITCH_LOG[to], leaving: old.session?.access_token });
  if (redeemed !== "ok") return null;
  // Close the session just left (only that one), so switching doesn't leave open sessions behind.
  if (old.session) await db.auth.admin.signOut(old.session.access_token, "local").catch(() => {});
  return target;
}
