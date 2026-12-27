import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PAGE_TOKEN, TOUCHED, TRAP } from "./form-guard-fields";

/**
 * Keeps bots from using our forms to email strangers. Every form that emails a code
 * carries a signed "when was this page made" token, a hidden box that should stay
 * empty, and whether anyone touched the page. Nothing here looks at the IP address:
 * a whole school can share one.
 *
 * A bot gets the same answer as a person (see src/app/actions/auth.ts), so it can't
 * learn what gave it away. A person refused by mistake can still press "Send a new
 * code", which only needs the token.
 */
export const MIN_SECONDS = 2;
export const TOKEN_MINUTES = 120;

export type BotReason = "hidden_box" | "no_page" | "too_fast" | "old_page" | "untouched";

const sign = (issued: string, key: string) => createHmac("sha256", `tfac-page-token:${key}`).update(issued).digest("base64url");

/** <made at, unix seconds>.<signature>. Empty when the site isn't set up: no code can be sent then anyway. */
export function makePageToken(key = process.env.SUPABASE_SERVICE_ROLE_KEY, now = Date.now()): string {
  if (!key) return "";
  const issued = String(Math.floor(now / 1000));
  return `${issued}.${sign(issued, key)}`;
}

function tokenProblem(token: unknown, key: string, now: number): BotReason | null {
  const [issued, sig, ...rest] = String(token ?? "").split(".");
  const want = Buffer.from(sign(issued, key));
  const got = Buffer.from(sig ?? "");
  if (rest.length || want.length !== got.length || !timingSafeEqual(want, got)) return "no_page";
  const age = Math.floor(now / 1000) - Number(issued);
  if (age < MIN_SECONDS) return "too_fast";
  return age > TOKEN_MINUTES * 60 ? "old_page" : null;
}

/** Why this submission looks automated, or null for a person. */
export function botReason(fields: Record<string, unknown>, key: string, now = Date.now()): BotReason | null {
  if (fields[TRAP]) return "hidden_box";
  const problem = tokenProblem(fields[PAGE_TOKEN], key, now);
  if (problem) return problem;
  return fields[TOUCHED] === "1" ? null : "untouched";
}
