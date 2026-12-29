import { describe, expect, it } from "vitest";
import { afterAsked, afterBooked, familyNextStep, familySetupStep, tutorNextStep, tutorSetupStep, type StepLesson } from "./next-step";

const NOW = Date.parse("2026-12-29T20:00:00Z"); // 3:00 PM Eastern
const at = (min: number) => new Date(NOW + min * 60000).toISOString();
const lesson = (startMin: number, x: Partial<StepLesson> = {}): StepLesson => ({
  id: "l1", status: "scheduled", start_at: at(startMin), end_at: at(startMin + 45), awaiting_me: false, subject_name: "Flute", tutor_name: "Maya R.", student_name: "Leo", move_start_at: null, ...x,
});
const book = { title: "Let’s get your first lesson with Leo on the calendar", detail: "It takes two taps.", href: "/dashboard/book?student=s1", others: false };

const T = { status: "active", hasTimes: true, hasMeet: true, parentApproved: true, accepting: true, canRequest: true, hasStudent: true, action: [] as StepLesson[], upcoming: [] as StepLesson[], book: null };
const tutor = (x: Partial<Parameters<typeof tutorNextStep>[0]>) => tutorNextStep({ ...T, ...x }, NOW);
const kid = { id: "s1", name: "Leo", hasInstrument: true, approved: true, hasTimes: true };
const F = { isStudent: false, students: [kid], offers: [] as string[], matched: true, selfMatching: false, action: [] as StepLesson[], upcoming: [] as StepLesson[], book: null };
const family = (x: Partial<Parameters<typeof familyNextStep>[0]>) => familyNextStep({ ...F, ...x }, NOW);

describe("a tutor, from signing up to teaching", () => {
  const fresh = { status: "pending", hasTimes: false, hasMeet: false, parentApproved: false, hasStudent: false };
  it("goes free times, Meet link, parent, then a student", () => {
    expect(tutor(fresh)?.key).toBe("times");
    expect(tutor({ ...fresh, hasTimes: true })?.key).toBe("meet");
    expect(tutor({ ...fresh, hasTimes: true, hasMeet: true })).toMatchObject({ key: "parent", waiting: true });
    expect(tutor({ hasStudent: false })).toMatchObject({ key: "find", href: "/dashboard/find-students" });
    expect(tutor({ hasStudent: false, canRequest: false })).toMatchObject({ key: "match", waiting: true });
    expect(tutor({ hasStudent: false, accepting: false })?.key).toBe("accepting");
  });
  it("still asks for the Meet link after the parent approved, or once live without one", () => {
    expect(tutor({ ...fresh, hasTimes: true, parentApproved: true })?.key).toBe("meet");
    expect(tutor({ hasMeet: false, upcoming: [lesson(600)] })?.key).toBe("meet");
  });
  it("says nothing while the account check runs, or when paused or removed", () => {
    expect(tutor({ status: "pending" })).toBeNull();
    for (const status of ["paused", "removed"]) {
      expect(tutor({ status, hasMeet: false })).toBeNull();
      expect(tutorSetupStep({ status, hasTimes: false, hasMeet: false, parentApproved: true })).toBeNull();
    }
  });
  it("answers first, then logs, then books", () => {
    const ask = lesson(3000, { id: "ask", status: "pending", awaiting_me: true });
    const over = lesson(-90, { id: "over", awaiting_me: true });
    expect(tutor({ action: [over, ask], book })).toMatchObject({ key: "answer", lessonId: "ask", href: "/dashboard/lessons/ask" });
    expect(tutor({ action: [over], book })).toMatchObject({ key: "log", lessonId: "over" });
    expect(tutor({ book })).toMatchObject({ key: "book", href: book.href });
  });
  it("after booking: when, how to join, and what to do afterward", () => {
    const s = tutor({ upcoming: [lesson(3000, { id: "later" }), lesson(1500, { id: "soon" })] })!;
    expect(s).toMatchObject({ key: "ready", waiting: true, lessonId: "soon", more: { href: "/dashboard/profile#meet" } });
    expect(s.todo).toHaveLength(3);
    expect(tutor({ upcoming: [lesson(1500, { status: "pending" })] })).toMatchObject({ key: "asked", title: "Waiting for Leo to say yes" });
  });
});

describe("a lesson that's open right now beats everything", () => {
  it("opens 15 minutes before and closes at the end", () => {
    expect(tutor({ upcoming: [lesson(16)], book })?.key).toBe("book");
    expect(tutor({ upcoming: [lesson(15)], book })?.key).toBe("join");
    expect(tutor({ upcoming: [lesson(-45)], book })?.key).toBe("join");
    expect(tutor({ upcoming: [lesson(-46)], book })?.key).toBe("book");
    expect(family({ upcoming: [lesson(-5)], action: [lesson(900, { id: "x", status: "pending", awaiting_me: true })] })).toMatchObject({ key: "join", title: "Your lesson is on right now" });
  });
});

describe("a family, from signing up to a lesson", () => {
  it("parent: add, approve, instrument, times, wait, book", () => {
    expect(family({ students: [], matched: false })?.key).toBe("add-student");
    expect(family({ students: [{ ...kid, approved: false }], matched: false })).toMatchObject({ key: "consent", title: "Approve lessons for Leo" });
    expect(family({ students: [{ ...kid, hasInstrument: false }], matched: false })?.key).toBe("instrument");
    expect(family({ students: [{ ...kid, hasTimes: false }], matched: false })).toMatchObject({ key: "times", studentId: "s1" });
    expect(family({ matched: false })).toMatchObject({ key: "match", title: "We’re finding Leo a tutor", waiting: true });
    expect(family({ matched: false, selfMatching: true })?.key).toBe("find");
    expect(family({ book })?.key).toBe("book");
  });
  it("student: waits for the parent, in words said to them", () => {
    expect(family({ isStudent: true, students: [{ ...kid, approved: false }], matched: false })).toMatchObject({ key: "parent", waiting: true });
    expect(family({ isStudent: true, matched: false })?.title).toBe("We’re finding you a tutor");
  });
  it("a second child who isn't approved doesn't hide the first one's lessons", () => {
    const students = [kid, { ...kid, id: "s2", name: "Ava", approved: false }];
    expect(familySetupStep({ isStudent: false, students })).toBeNull();
    expect(family({ students, book })?.key).toBe("book");
    expect(family({ students, matched: false })?.title).toBe("We’re finding Leo a tutor");
  });
  it("a tutor's request comes before everything but an answer", () => {
    expect(family({ matched: false, offers: ["Maya"] })).toMatchObject({ key: "offer", title: "Maya wants to be your tutor" });
    expect(family({ offers: ["Maya"], action: [lesson(-90, { awaiting_me: true })] })).toMatchObject({ key: "attendance", title: "Was Maya at the lesson?" });
  });
  it("names the new time when the tutor asks to move a lesson", () => {
    expect(family({ action: [lesson(3000, { awaiting_me: true, move_start_at: at(4000) })] })).toMatchObject({ key: "answer", title: "Maya asked to move your lesson" });
  });
});

describe("what happens after booking", () => {
  it("gives the exact time Join opens, in Eastern time", () => {
    for (const r of ["student", "parent", "tutor"] as const) expect(afterBooked("2026-12-30T22:00:00Z", r, "Maya")[1]).toContain("4:45 PM");
    expect(afterAsked("Leo")[0]).toContain("Leo");
  });
});
