import { describe, expect, it } from "vitest";
import type { MySession } from "./data";
import { lessonOutcome, lessonWhen, lessonWho, questionFromSession, type LessonQuestion } from "./lesson-question";

const now = Date.parse("2026-10-01T12:00:00Z");
const start = "2026-10-08T21:00:00Z"; // Thursday 5 PM Eastern
const s = (o: Partial<MySession>) =>
  ({ id: "a", status: "pending", start_at: start, duration_minutes: 30, my_side: "family", awaiting_me: true, proposed_by: "tutor", respond_by: null, move_start_at: null, move_respond_by: null, subject_name: "Clarinet", student_name: "Leo", tutor_name: "Maya R.", ...o }) as MySession;
const q = (o: Partial<LessonQuestion> = {}) => ({ ...questionFromSession(s({}), false, now)!, ...o });

describe("questionFromSession", () => {
  it("asks only while there's something this person can still answer", () => {
    expect(questionFromSession(s({}), false, now)?.question).toBe("lesson");
    expect(questionFromSession(s({ awaiting_me: false }), false, now)).toBeNull();
    expect(questionFromSession(s({ respond_by: "2026-10-01T11:00:00Z" }), false, now)).toBeNull();
    expect(questionFromSession(s({ start_at: "2026-10-01T11:00:00Z" }), false, now)).toBeNull();
    const move = { status: "scheduled", move_start_at: "2026-10-09T21:00:00Z", move_proposed_by: "tutor" as const };
    expect(questionFromSession(s(move), false, now)?.question).toBe("move");
    expect(questionFromSession(s({ ...move, my_side: "tutor" }), false, now)).toBeNull();
    // Waiting on attendance is a different question.
    expect(questionFromSession(s({ status: "completed" }), false, now)).toBeNull();
  });
});

describe("wording", () => {
  it("names who it's with from the reader's side", () => {
    expect(lessonWho(q(), "family")).toBe("Clarinet for Leo with Maya R.");
    expect(lessonWho(q({ self: true }), "family")).toBe("Clarinet with Maya R.");
    expect(lessonWho(q({ self: true }), "guardian")).toBe("Clarinet for Leo with Maya R.");
    expect(lessonWho(q(), "tutor")).toBe("Clarinet with Leo");
  });
  it("gives the day and time in Eastern time, and every week of a weekly request", () => {
    expect(lessonWhen(start, 30)).toEqual({ day: "Thursday, Oct 8", time: "5:00 PM ET · 30 min" });
    expect(lessonWhen(start, 30, 3, "2026-10-22T21:00:00Z").day).toBe("Thursdays, Oct 8 to Oct 22");
  });
  it("says how it stands for every status", () => {
    for (const status of ["pending", "scheduled", "declined", "expired", "cancelled", "completed", "confirmed", "verified", "disputed", "rejected"])
      expect(lessonOutcome(q({ status, question: null }), "family").title.length).toBeGreaterThan(5);
    expect(lessonOutcome(q({ status: "pending", question: null }), "tutor").title).toBe("Waiting for Leo");
  });
});
