import { describe, expect, it } from "vitest";
import { attendanceEvidence } from "./attendance";

const start_at = "2026-10-06T20:00:00.000Z";
const at = (min: number) => new Date(Date.parse(start_at) + min * 60000).toISOString();
const row = (tutor: number | null, family: number | null) => ({
  start_at,
  tutor_joined_at: tutor === null ? null : at(tutor),
  family_joined_at: family === null ? null : at(family),
});

describe("attendanceEvidence", () => {
  it("is solid when both sides opened the lesson around the start", () => {
    expect(attendanceEvidence(row(-5, 2))).toMatchObject({ level: "both", solid: true });
    expect(attendanceEvidence(row(15, 15)).solid).toBe(true);
  });
  it("points out a late side", () => {
    expect(attendanceEvidence(row(16, 0))).toMatchObject({ level: "late", solid: false, label: "Tutor opened it 16 min late" });
    expect(attendanceEvidence(row(0, 40)).label).toBe("Student opened it 40 min late");
    expect(attendanceEvidence(row(20, 40)).label).toBe("Tutor opened it 20 min late, student 40 min late");
  });
  it("points out a missing side", () => {
    expect(attendanceEvidence(row(0, null))).toMatchObject({ level: "one", solid: false, label: "Only the tutor opened it" });
    expect(attendanceEvidence(row(null, 0)).label).toBe("Only the student opened it");
    expect(attendanceEvidence(row(null, null))).toMatchObject({ level: "none", solid: false });
  });
  it("says nothing when the database doesn't send it yet", () => {
    expect(attendanceEvidence({ start_at })).toMatchObject({ level: "unknown", solid: true, label: null });
  });
});
