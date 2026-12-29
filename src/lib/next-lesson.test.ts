import { describe, expect, it } from "vitest";
import { bookNudge, checkFirst, homeNudge, isIdle, mostDue, type Pair } from "./next-lesson";

const now = Date.parse("2027-01-10T17:00:00Z");
const ago = (days: number) => new Date(now - days * 86400000).toISOString();
const pair = (p: Partial<Pair> = {}): Pair => ({ done: 1, lastAt: ago(1), matchedAt: ago(20), ahead: false, ...p });

describe("isIdle", () => {
  it("starts exactly three days after the last lesson", () => {
    expect(isIdle(pair({ lastAt: ago(2.99) }), now)).toBe(false);
    expect(isIdle(pair({ lastAt: ago(3) }), now)).toBe(true);
  });
  it("never with something booked or waiting for an answer", () => {
    expect(isIdle(pair({ lastAt: ago(9), ahead: true }), now)).toBe(false);
  });
  it("counts from the match when there hasn't been a lesson", () => {
    expect(isIdle(pair({ done: 0, lastAt: null, matchedAt: ago(4) }), now)).toBe(true);
    expect(isIdle(pair({ done: 0, lastAt: null, matchedAt: ago(1) }), now)).toBe(false);
    expect(isIdle(pair({ done: 0, lastAt: null, matchedAt: null }), now)).toBe(false);
  });
});

describe("mostDue", () => {
  it("picks someone with nothing booked, longest wait first", () => {
    const a = pair({ lastAt: ago(9), ahead: true });
    const b = pair({ lastAt: ago(2) });
    const c = pair({ lastAt: ago(5) });
    expect(mostDue([a, b, c])).toBe(c);
    expect(mostDue([a])).toBe(a);
    expect(mostDue([])).toBeNull();
  });
});

describe("checkFirst", () => {
  it("points at one place only, messages before booking", () => {
    expect(checkFirst({ unread: 2, idle: true })).toBe("messages");
    expect(checkFirst({ unread: 0, idle: true })).toBe("book");
    expect(checkFirst({ unread: 0, idle: false })).toBeNull();
  });
});

describe("what it says", () => {
  const tutor = { reader: "tutor", student: "Zoe", tutor: "Arnav" } as const;
  it("is personal to the reader and counts the lessons", () => {
    expect(homeNudge(pair(), tutor, now)).toEqual({ title: "You just did your first lesson with Zoe!", detail: "Let’s get the second one booked now." });
    expect(homeNudge(pair({ done: 2 }), { ...tutor, reader: "student" }, now).title).toBe("You just did your second lesson with Arnav!");
    expect(homeNudge(pair({ done: 3 }), { ...tutor, reader: "parent" }, now).title).toBe("Zoe just did their third lesson!");
  });
  it("doesn't say 'just' about something long ago, and handles more than ten lessons", () => {
    expect(homeNudge(pair({ lastAt: ago(12) }), tutor, now).title).toBe("It’s been 12 days since your lesson with Zoe");
    expect(homeNudge(pair({ done: 14 }), tutor, now)).toEqual({ title: "You just finished lesson 14 with Zoe!", detail: "Let’s get the next one booked now." });
    expect(homeNudge(pair({ done: 10 }), tutor, now).detail).toBe("Let’s get the next one booked now.");
  });
  it("never congratulates anyone on a lesson that hasn't happened", () => {
    expect(homeNudge(pair({ done: 0, lastAt: null }), tutor, now).title).toMatch(/^Let’s get your first lesson with Zoe/);
    expect(homeNudge(pair({ done: 0 }), tutor, now).title).toMatch(/^Let’s get your next lesson with Zoe/);
    expect(bookNudge(0, tutor)).toBeNull();
    expect(bookNudge(1, { ...tutor, reader: "student" })).toBe("You had a great first lesson with Arnav. Let’s do another one!");
    expect(bookNudge(12, { ...tutor, reader: "parent" })).toBe("Zoe had a great lesson 12 with Arnav. Let’s do another one!");
  });
});
