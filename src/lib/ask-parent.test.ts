import { describe, expect, it } from "vitest";
import { ASK_AGAIN_MS, askParentDue, askParentText, parseAsked } from "./ask-parent";

const SENT = "2026-12-27T17:00:00+00:00";
const closed = { at: 1_000_000, sentAt: SENT };

describe("when the ask-your-parent pop-up shows", () => {
  it("shows on a new visit", () => expect(askParentDue(null, SENT, 0)).toBe(true));
  it("stays away for an hour after it's closed, then comes back", () => {
    expect(askParentDue(closed, SENT, closed.at + 1)).toBe(false);
    expect(askParentDue(closed, SENT, closed.at + ASK_AGAIN_MS - 1)).toBe(false);
    expect(askParentDue(closed, SENT, closed.at + ASK_AGAIN_MS)).toBe(true);
  });
  it("shows at once when another email goes to the parent", () => expect(askParentDue(closed, "2026-12-27T17:05:00+00:00", closed.at + 1)).toBe(true));
  it("isn't hidden for good by a clock that was wrong", () => expect(askParentDue(closed, SENT, closed.at - 5)).toBe(true));
  it("treats unreadable saved state as a new visit", () => {
    for (const raw of [null, "", "nope", "null", "[]", '{"at":"x"}']) expect(parseAsked(raw)).toBeNull();
    expect(parseAsked(JSON.stringify(closed))).toEqual(closed);
  });
});

describe("the text to a parent", () => {
  it("says what to do and what it unlocks, and has no link that approves", () => {
    const tutor = askParentText("tutor", "Teach for a Cause", "pat@example.test");
    expect(tutor).toContain("pat@example.test");
    expect(tutor).toContain("music tutor");
    expect(askParentText("student", "Teach for a Cause", "pat@example.test")).toContain("music lessons");
    expect(tutor).not.toMatch(/https?:|guardian/);
  });
});
