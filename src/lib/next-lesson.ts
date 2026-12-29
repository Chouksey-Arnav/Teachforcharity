/**
 * The nudge toward the next lesson: who needs one, and what to say to them.
 * Pure, so Home, Book and the menu all say the same thing.
 */
export const IDLE_DAYS = 3;

/** One tutor and student, seen from either side. */
export interface Pair {
  /** Lessons that happened. */
  done: number;
  /** The last lesson that has ended, or null. */
  lastAt: string | null;
  /** When they were matched: what "nothing booked for 3 days" counts from before a first lesson. */
  matchedAt: string | null;
  /** Something is booked or waiting for an answer. */
  ahead: boolean;
}

const daysSince = (iso: string | null, now: number) => (iso ? Math.floor((now - Date.parse(iso)) / 86400000) : 0);

/** Nothing ahead, and three days since the last lesson (or since they were matched). */
export function isIdle(p: Pair, now = Date.now()): boolean {
  return !p.ahead && daysSince(p.lastAt ?? p.matchedAt, now) >= IDLE_DAYS;
}

/** Who to suggest first: nobody booked, then whoever has waited longest. */
export function mostDue<T extends Pair>(pairs: T[]): T | null {
  const at = (p: Pair) => Date.parse(p.lastAt ?? p.matchedAt ?? "") || Infinity;
  return [...pairs].sort((a, b) => Number(a.ahead) - Number(b.ahead) || at(a) - at(b))[0] ?? null;
}

/** "Check here first" goes in one place at a time: two firsts would be none. Someone waiting for a reply wins. */
export function checkFirst(s: { unread: number; idle: boolean }): "messages" | "book" | null {
  return s.unread > 0 ? "messages" : s.idle ? "book" : null;
}

const WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const nth = (n: number) => WORDS[n - 1] ?? null;

export interface Voice {
  /** Who is reading. */
  reader: "student" | "parent" | "tutor";
  /** The student's first name. */
  student: string;
  /** The tutor's first name. */
  tutor: string;
}

/** Home: read right after "Hi, Arnav". */
export function homeNudge(p: Pair, v: Voice, now = Date.now()): { title: string; detail: string } {
  const mine = v.reader !== "parent";
  const other = v.reader === "tutor" ? v.student : v.tutor;
  if (p.ahead) return { title: "Your next lesson is on its way", detail: `Want another one? The more ${mine ? "you" : v.student} and ${other} play together, the faster it clicks.` };
  if (!p.done)
    return {
      // A lesson that ended but isn't counted yet (not logged, or disputed) isn't something to celebrate, or to deny.
      title: mine ? `Let’s get your ${p.lastAt ? "next" : "first"} lesson with ${other} on the calendar` : `Let’s get ${v.student}’s ${p.lastAt ? "next" : "first"} lesson on the calendar`,
      detail: "It takes two taps.",
    };
  const days = daysSince(p.lastAt, now);
  const next = nth(p.done + 1);
  const who = mine ? "You" : v.student;
  // "Just" stops being true after a week.
  if (days > 7) return { title: `It’s been ${days} days since ${mine ? `your lesson with ${other}` : `${v.student}’s last lesson`}`, detail: "Let’s get the next one booked before the momentum goes." };
  return {
    title: nth(p.done) ? `${who} just did ${mine ? "your" : "their"} ${nth(p.done)} lesson${v.reader === "parent" ? "" : ` with ${other}`}!` : `${who} just finished lesson ${p.done}${v.reader === "parent" ? "" : ` with ${other}`}!`,
    detail: next ? `Let’s get the ${next} one booked now.` : "Let’s get the next one booked now.",
  };
}

/** The booking form, above the suggested times. Null before a first lesson: nothing to look back on yet. */
export function bookNudge(done: number, v: Voice): string | null {
  if (!done) return null;
  const which = nth(done);
  const them = v.reader === "tutor" ? v.student : v.tutor;
  const who = v.reader === "parent" ? v.student : "You";
  return `${who} had a great ${which ? `${which} lesson` : `lesson ${done}`} with ${them}. Let’s do another one!`;
}
