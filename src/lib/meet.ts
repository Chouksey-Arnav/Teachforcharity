/**
 * Accepts the ways people paste a Meet link ("meet.google.com/abc-defg-hij",
 * "https://meet.google.com/abc-defg-hij?authuser=0", or just "abc-defg-hij")
 * and returns the canonical https URL, or null if it isn't a Meet meeting code.
 */
export function normalizeMeetUrl(input: string): string | null {
  const raw = (input ?? "").trim().toLowerCase();
  if (!raw) return null;
  const code = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
  if (code.test(raw)) return `https://meet.google.com/${raw}`;
  const withScheme = /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.hostname !== "meet.google.com") return null;
  const path = url.pathname.replace(/^\/+|\/+$/g, "");
  return code.test(path) ? `https://meet.google.com/${path}` : null;
}

/**
 * The Meet link inside whatever was pasted. Google's own "share" button copies a whole sentence
 * ("To join the video meeting, click this link: https://meet.google.com/…"), not just the link.
 */
export function findMeetUrl(input: string): string | null {
  const whole = normalizeMeetUrl(input);
  if (whole) return whole;
  for (const word of (input ?? "").split(/[\s<>"]+/)) {
    // A bare code inside a sentence could be ordinary words, so here it needs the address too.
    const url = /meet\.google\.com/i.test(word) ? normalizeMeetUrl(word.replace(/^[(\[]+|[.,;:!?)\]]+$/g, "")) : null;
    if (url) return url;
  }
  return null;
}

/** Why what they pasted won't work, in words that say what to do instead. */
export function meetProblem(input: string): string | null {
  const raw = (input ?? "").trim().toLowerCase();
  if (!raw || findMeetUrl(raw)) return null;
  if (/zoom\.us|teams\.(microsoft|live)|webex/.test(raw)) return "Lessons only happen on Google Meet, so we need a Google Meet link.";
  if (/meet\.google\.com\/?(new|landing)?\/?([?#].*)?$/.test(raw)) return "That’s the Google Meet home page. Make a meeting there first, then copy its link.";
  return "That doesn’t look like a Google Meet link. It looks like meet.google.com/abc-defg-hij.";
}
