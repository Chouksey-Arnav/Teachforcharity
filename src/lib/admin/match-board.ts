import type { Level } from "@/lib/constants";

/** What `admin_match_board()` returns, and the plain facts the admin pages show. No scores: the admin decides. */
export interface BoardStudent {
  id: string; name: string; grade: number | null; county: string | null; notes: string | null;
  family_id: string; family_name: string; family_email: string;
  consent: boolean; can_message: boolean; availability: string[]; goals: string[]; joined: string;
  subjects: { id: string; name: string; level: Level; covered: boolean }[];
}
export interface BoardTutor {
  id: string; name: string; email: string; status: "pending" | "active" | "paused"; onboarded: boolean;
  grade: number | null; school: string | null; county: string | null; accepting: boolean;
  parent_name: string | null; parent_email: string | null; parent_approved: boolean; parent_asked_at: string | null;
  has_times: boolean; has_meet: boolean; check: string | null; reason: string | null;
  max_students: number; students: number; availability: string[]; joined: string;
  subjects: { id: string; name: string; levels: Level[] }[];
}
export interface BoardPair {
  id: string; tutor_id: string; tutor_name: string; student_id: string; student_name: string; family_id: string;
  subject: string; started: string; next_lesson: string | null; lessons: number;
}
export interface Board { students: BoardStudent[]; tutors: BoardTutor[]; pairs: BoardPair[] }

/** One instrument one student still needs a tutor for. */
export interface Need { student: BoardStudent; subject: BoardStudent["subjects"][number] }

/** Every student and instrument the admin can match today, longest wait first. */
export function needs(b: Board): Need[] {
  return b.students.filter((s) => s.consent).flatMap((student) => student.subjects.filter((x) => !x.covered).map((subject) => ({ student, subject })));
}

/** Signed up, but can't be matched yet: a parent hasn't approved, or there's no instrument. */
export function notReady(b: Board): { student: BoardStudent; why: "parent" | "instrument" }[] {
  return b.students.filter((s) => !s.consent || !s.subjects.length).map((student) => ({ student, why: student.consent ? "instrument" : "parent" }));
}

export interface Option {
  tutor: BoardTutor;
  /** Free times both have. Null when either hasn't given any. */
  shared: string[] | null;
  teachesLevel: boolean;
  seats: number;
  /** Why the database would refuse this match, if it would. */
  blocked: "full" | "not_accepting" | null;
}

/** Approved tutors who teach the instrument: those who can take a student first, then the most times in common. */
export function options(b: Board, { student, subject }: Need): Option[] {
  return b.tutors
    .filter((t) => t.status === "active" && t.subjects.some((x) => x.id === subject.id))
    .map((tutor): Option => {
      const seats = Math.max(0, tutor.max_students - tutor.students);
      return {
        tutor,
        shared: tutor.availability.length && student.availability.length ? student.availability.filter((x) => tutor.availability.includes(x)) : null,
        teachesLevel: tutor.subjects.find((x) => x.id === subject.id)!.levels.includes(subject.level),
        seats,
        blocked: !tutor.accepting ? "not_accepting" : seats === 0 ? "full" : null,
      };
    })
    .sort((x, y) => Number(Boolean(x.blocked)) - Number(Boolean(y.blocked)) || (y.shared?.length ?? 0) - (x.shared?.length ?? 0) || Number(y.teachesLevel) - Number(x.teachesLevel) || x.tutor.name.localeCompare(y.tutor.name));
}

/** Tutors who teach the instrument but aren't approved yet: who to chase. */
export function almost(b: Board, subjectId: string): BoardTutor[] {
  return b.tutors.filter((t) => t.status === "pending" && t.subjects.some((x) => x.id === subjectId));
}

/** What a tutor who isn't live still needs. An empty list means they're ready for the admin to approve. */
export function missing(t: BoardTutor): string[] {
  return [
    ...(t.onboarded ? [] : ["finish signing up"]),
    ...(t.parent_approved ? [] : ["parent’s approval"]),
    ...(t.has_meet ? [] : ["Google Meet link"]),
    ...(t.has_times ? [] : ["free times"]),
  ];
}

/** Where a tutor's parent stands. "remind" is the only one an admin can email about; the database enforces the same rule. */
export type ParentStep = "approved" | "remind" | "no_email" | "stopped";
export function parentStep(t: Pick<BoardTutor, "status" | "parent_approved" | "parent_email">): ParentStep {
  if (t.parent_approved) return "approved";
  // Paused with no approval: the parent said no, or took it back. They aren't chased.
  if (t.status !== "pending") return "stopped";
  return t.parent_email ? "remind" : "no_email";
}

/** Tutors who aren't live, those ready to approve first. */
export function approvals(b: Board): BoardTutor[] {
  return b.tutors.filter((t) => t.status !== "active").sort((x, y) => missing(x).length - missing(y).length || x.joined.localeCompare(y.joined));
}

export const readyToApprove = (b: Board) => approvals(b).filter((t) => t.status === "pending" && !missing(t).length);
