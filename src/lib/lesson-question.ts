/**
 * One lesson, one question: what the page behind a lesson email or alert says.
 * Pure, so the public page (/lesson/<token>) and the signed-in lesson page word
 * things the same way (and it's unit tested).
 */
import type { MySession } from "./data";
import type { AnswerSide } from "./links";
import { formatTime } from "./time";

/** What public.lesson_question returns. */
export interface LessonQuestion {
  id: string;
  status: string;
  question: "lesson" | "move" | null;
  start_at: string;
  minutes: number;
  /** How many weekly lessons one answer covers. */
  weeks: number;
  until: string | null;
  move_start_at: string | null;
  move_minutes: number | null;
  respond_by: string | null;
  note: string | null;
  subject: string;
  student_name: string;
  tutor_name: string;
  /** The student has their own account. */
  self: boolean;
  student_id: string;
  tutor_id: string;
}

/** The same question from a signed-in lesson, or null when there's nothing to answer. */
export function questionFromSession(s: MySession, self: boolean, now = Date.now()): LessonQuestion | null {
  const open = (by: string | null) => Date.parse(s.start_at) > now && (!by || Date.parse(by) > now);
  const question =
    s.status === "pending" && s.awaiting_me && open(s.respond_by)
      ? "lesson"
      : s.status === "scheduled" && s.move_start_at && s.move_proposed_by !== s.my_side && open(s.move_respond_by)
        ? "move"
        : null;
  if (!question) return null;
  return {
    id: s.id,
    status: s.status,
    question,
    start_at: s.start_at,
    minutes: s.duration_minutes,
    weeks: s.pending_weeks ?? 1,
    until: s.pending_until ?? null,
    move_start_at: s.move_start_at,
    move_minutes: s.move_minutes,
    respond_by: question === "lesson" ? s.respond_by : s.move_respond_by,
    note: question === "lesson" ? s.request_note : s.move_note,
    subject: s.subject_name,
    student_name: s.student_name,
    tutor_name: s.tutor_name,
    self,
    student_id: s.student_id,
    tutor_id: s.tutor_id,
  };
}

/** "Clarinet with Maya R.", "Clarinet for Leo with Maya R.", "Clarinet with Leo". */
export function lessonWho(q: LessonQuestion, side: AnswerSide): string {
  if (side === "tutor") return `${q.subject} with ${q.student_name}`;
  return side === "family" && q.self ? `${q.subject} with ${q.tutor_name}` : `${q.subject} for ${q.student_name} with ${q.tutor_name}`;
}

const part = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o }).format(new Date(iso));
const day = (iso: string) => part(iso, { month: "short", day: "numeric" });

/** The day on one line and the time on the next: "Thursday, Oct 1", "5:00 PM ET · 30 min" (or every Thursday, for a weekly request). */
export function lessonWhen(start: string, minutes: number, weeks = 1, until: string | null = null): { day: string; time: string } {
  const weekday = part(start, { weekday: "long" });
  return {
    day: weeks > 1 && until ? `${weekday}s, ${day(start)} to ${day(until)}` : `${weekday}, ${day(start)}`,
    time: `${formatTime(start)} ET · ${minutes} min`,
  };
}

export interface Outcome {
  title: string;
  body: string;
  tone: "success" | "info" | "warning";
}

/** How it stands when there's nothing (left) for this person to answer. */
export function lessonOutcome(q: LessonQuestion, side: AnswerSide): Outcome {
  const other = side === "tutor" ? q.student_name : q.tutor_name;
  switch (q.status) {
    case "scheduled":
      return q.move_start_at
        ? { title: "This lesson is booked", body: `${other} was asked about moving it. It stays at this time until they answer.`, tone: "success" }
        : { title: "This lesson is booked", body: "Nothing else to do. We’ll send a reminder before it starts.", tone: "success" };
    case "pending":
      return { title: `Waiting for ${other}`, body: `${other} has been asked about this time. We’ll tell you either way.`, tone: "info" };
    case "declined":
      return { title: "Declined", body: "Nothing was booked, and everyone has been told.", tone: "info" };
    case "expired":
      return { title: "This request ran out of time", body: "Nobody answered in time, so nothing was booked.", tone: "warning" };
    case "cancelled":
      return { title: "This lesson was cancelled", body: "Nothing else to do.", tone: "info" };
    default:
      return { title: "This lesson is over", body: "Nothing else to do here.", tone: "info" };
  }
}
