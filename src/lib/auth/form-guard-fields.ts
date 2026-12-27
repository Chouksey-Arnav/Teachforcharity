/** Shared by the page (src/components/auth/form-guard.tsx) and the server's check (form-guard.ts). */

/** A box no person can see. Bots that fill in every box fill this one too. */
export const TRAP = "website";
/** When the server made this page, signed. */
export const PAGE_TOKEN = "pageToken";
/** "1" once anyone has tapped, clicked or typed on the page, "0" if nobody has. */
export const TOUCHED = "touched";

/**
 * The server's answer when a good form comes from a page only just opened. The page waits a little longer than the
 * server's minimum and sends again, so someone whose browser fills everything in at once just sees the button spin.
 */
export const TOO_SOON = "TOO_SOON";
export const RETRY_MS = 2100;
/** A tab open longer than this gets a new token before it sends, well before the old one runs out. */
export const RENEW_MS = 60 * 60_000;
