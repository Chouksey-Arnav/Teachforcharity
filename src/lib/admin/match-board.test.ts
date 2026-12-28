import { describe, expect, it } from "vitest";
import { almost, approvals, missing, needs, notReady, options, parentStep, readyToApprove, type Board, type BoardStudent, type BoardTutor } from "./match-board";

const student = (p: Partial<BoardStudent>): BoardStudent => ({
  id: "s", name: "Leo", grade: 7, county: null, notes: null, family_id: "f", family_name: "Pat", family_email: "p@example.test", consent: true, can_message: true,
  availability: ["mon_evening", "tue_evening"], goals: [], joined: "2026-10-01", subjects: [{ id: "clar", name: "Clarinet", level: "beginner", covered: false }], ...p,
});
const tutor = (p: Partial<BoardTutor>): BoardTutor => ({
  id: "t", name: "Maya", email: "m@example.test", status: "active", onboarded: true, grade: 11, school: null, county: null, accepting: true, parent_name: "Gale", parent_email: "g@example.test",
  parent_approved: true, parent_asked_at: null, has_times: true, has_meet: true, check: null, reason: null, max_students: 2, students: 0, availability: ["mon_evening"], joined: "2026-10-01",
  subjects: [{ id: "clar", name: "Clarinet", levels: ["beginner"] }], ...p,
});
const board = (p: Partial<Board>): Board => ({ students: [], tutors: [], pairs: [], ...p });

describe("match board", () => {
  it("lists one row per instrument still without a tutor, and nobody whose parent hasn't approved", () => {
    const b = board({
      students: [
        student({ id: "a", subjects: [{ id: "clar", name: "Clarinet", level: "beginner", covered: true }, { id: "fl", name: "Flute", level: "beginner", covered: false }] }),
        student({ id: "b", consent: false }),
        student({ id: "c", subjects: [] }),
      ],
    });
    expect(needs(b).map((n) => `${n.student.id}:${n.subject.id}`)).toEqual(["a:fl"]);
    expect(notReady(b).map((n) => `${n.student.id}:${n.why}`)).toEqual(["b:parent", "c:instrument"]);
  });

  it("offers approved tutors of the same instrument, who can take a student first", () => {
    const b = board({
      students: [student({})],
      tutors: [
        tutor({ id: "full", students: 2, availability: ["mon_evening", "tue_evening"] }),
        tutor({ id: "one" }),
        tutor({ id: "two", availability: ["mon_evening", "tue_evening"] }),
        tutor({ id: "flute", subjects: [{ id: "fl", name: "Flute", levels: ["beginner"] }] }),
        tutor({ id: "pending", status: "pending" }),
        tutor({ id: "closed", accepting: false, availability: [] }),
      ],
    });
    const o = options(b, needs(b)[0]);
    expect(o.map((x) => x.tutor.id)).toEqual(["two", "one", "full", "closed"]);
    expect(o.map((x) => x.blocked)).toEqual([null, null, "full", "not_accepting"]);
    expect(o[3].shared).toBeNull();
    expect(almost(b, "clar").map((t) => t.id)).toEqual(["pending"]);
  });

  it("offers a reminder only while a parent with an email still has to answer", () => {
    const step = (p: Partial<BoardTutor>) => parentStep(tutor({ status: "pending", parent_approved: false, ...p }));
    expect(step({})).toBe("remind");
    expect(step({ onboarded: false })).toBe("remind");
    expect(step({ parent_email: null })).toBe("no_email");
    expect(step({ parent_approved: true })).toBe("approved");
    expect(step({ status: "active", parent_approved: true })).toBe("approved");
    expect(step({ status: "paused" })).toBe("stopped");
  });

  it("only calls a tutor ready when their parent approved and setup is done", () => {
    const b = board({ tutors: [tutor({ id: "x", status: "pending", parent_approved: false, has_meet: false }), tutor({ id: "y", status: "pending" }), tutor({ id: "z", status: "paused" }), tutor({ id: "live" })] });
    expect(missing(b.tutors[0])).toEqual(["parent’s approval", "Google Meet link"]);
    expect(readyToApprove(b).map((t) => t.id)).toEqual(["y"]);
    expect(approvals(b).map((t) => t.id)).toEqual(["y", "z", "x"]);
  });
});
