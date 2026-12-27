/** When the "Go tell your parent right now" pop-up shows, and the text a student or tutor can send. */

/** How long closing the pop-up keeps it away while the page stays open. */
export const ASK_AGAIN_MS = 60 * 60_000;

/** What closing it remembers, per tab: a new visit asks again. */
export interface AskedParent {
  /** When it was closed (ms). */
  at: number;
  /** Which email to the parent it was about (guardian last_invited_at). */
  sentAt: string;
}

/** Due on a new visit, as soon as another email goes to the parent, and an hour after it was last closed. */
export function askParentDue(closed: AskedParent | null, sentAt: string, now: number): boolean {
  if (!closed || closed.sentAt !== sentAt) return true;
  // A clock that went backwards counts as due rather than hiding it for good.
  return now - closed.at >= ASK_AGAIN_MS || now < closed.at;
}

/** What was saved, or null if it's missing or unreadable. */
export function parseAsked(raw: string | null): AskedParent | null {
  try {
    const v = JSON.parse(raw ?? "null");
    return v && typeof v.at === "number" && typeof v.sentAt === "string" ? { at: v.at, sentAt: v.sentAt } : null;
  } catch {
    return null;
  }
}

/** The text to a parent. Never add the approval link: whoever has it can approve, and this is the kid's phone. */
export function askParentText(who: "student" | "tutor", siteName: string, parentEmail: string): string {
  const what = who === "tutor" ? "volunteer as a music tutor" : "start free music lessons";
  return `Hi! Can you check your email (${parentEmail}) for a message from ${siteName} and tap the button to approve me? I can’t ${what} until you do. It takes a minute. If you don’t see it, look in spam.`;
}
