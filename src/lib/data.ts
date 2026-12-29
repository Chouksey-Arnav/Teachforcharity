import "server-only";
import { cache } from "react";
import { createClient } from "./supabase/server";
import type { Database } from "./database.types";
import type { PracticeItem } from "./practice";
import type { Level } from "./constants";
import type { PublicConfig } from "./viewer";
import { type StudentProfile, type TutorCandidate, type TutorSubject } from "./matching";
import { MAX_UPCOMING, defaultMinutes, openSlots, type BusyInterval, type OpenSlot } from "./slots";
import { describeUpdate, safeUpdateHref, type UpdateItem, type UpdateRow, type Viewer as UpdateViewer } from "./updates";
import { formatRelative } from "./time";
import type { Pair } from "./next-lesson";

type Supa = Awaited<ReturnType<typeof createClient>>;

export interface FamilyStudent {
  id: string;
  first_name: string;
  /** Null only while a student's own sign-up waits for a parent (never on the dashboard). */
  grade: number | null;
  county: string | null;
  school: string | null;
  goals: string[];
  learning_style: string | null;
  explain_style: string | null;
  availability: string[];
  preferred_minutes: number;
  notes: string | null;
  interests: string[];
  is_active: boolean;
  created_at: string;
  subjects: { subject_id: string; slug: string; name: string; family: string; level: Level; years_playing: number | null; in_school_program: boolean; has_instrument: boolean }[];
  /** The current, signed (not withdrawn) consent. */
  consent: { signed_at: string; guardian_name: string; version: string; phone: string | null } | null;
  /** Whether lessons and messaging are unlocked. Mirrors private.has_consent() in the database. */
  consentActive: boolean;
}

/** "none": nobody has signed the current consent · "active": signed, lessons unlocked. */
export type ConsentState = "none" | "active";

export function consentState(s: Pick<FamilyStudent, "consentActive">): ConsentState {
  return s.consentActive ? "active" : "none";
}

export async function getFamilyStudents(supabase: Supa, familyId: string, config: PublicConfig | null): Promise<FamilyStudent[]> {
  const consentVersion = config?.consent_version;
  const { data } = await supabase
    .from("students")
    .select(
      "*, student_subjects(subject_id, level, years_playing, in_school_program, has_instrument, subjects(slug, name, family)), consents(signed_at, guardian_name, guardian_phone, version, revoked_at, verification_status)",
    )
    .eq("family_id", familyId)
    .order("created_at");
  return (data ?? []).map((s) => {
    const row =
      (s.consents ?? []).find((c) => c.version === consentVersion && !c.revoked_at && c.verification_status !== "rejected") ?? null;
    const consent = row
      ? {
          signed_at: row.signed_at,
          guardian_name: row.guardian_name,
          version: row.version,
          phone: row.guardian_phone,
        }
      : null;
    return {
      id: s.id,
      first_name: s.first_name,
      grade: s.grade,
      county: s.county,
      school: s.school,
      goals: s.goals,
      learning_style: s.learning_style,
      explain_style: s.explain_style,
      availability: s.availability,
      preferred_minutes: s.preferred_minutes,
      notes: s.notes,
      interests: s.interests ?? [],
      is_active: s.is_active,
      created_at: s.created_at,
      subjects: (s.student_subjects ?? []).map((ss) => ({
        subject_id: ss.subject_id,
        slug: ss.subjects?.slug ?? "",
        name: ss.subjects?.name ?? "Instrument",
        family: ss.subjects?.family ?? "other",
        level: ss.level as Level,
        years_playing: ss.years_playing,
        in_school_program: ss.in_school_program,
        has_instrument: ss.has_instrument,
      })),
      consent,
      consentActive: consent !== null,
    };
  });
}

export function toStudentProfile(s: FamilyStudent, currentTutorIds: string[] = [], keptTutorIds: string[] = []): StudentProfile {
  return {
    id: s.id,
    firstName: s.first_name,
    goals: s.goals,
    learningStyle: s.learning_style,
    explainStyle: s.explain_style,
    availability: s.availability,
    preferredMinutes: s.preferred_minutes,
    subjects: s.subjects.map((x) => ({ subjectId: x.subject_id, slug: x.slug, name: x.name, family: x.family, level: x.level })),
    interests: s.interests,
    county: s.county,
    currentTutorIds,
    keptTutorIds,
  };
}

export interface DirectoryTutor extends TutorCandidate {
  avatarPath: string | null;
  grade: number | null;
  school: string | null;
  county: string | null;
  bio: string | null;
  lessonsCompleted: number;
  verifiedMinutes: number;
}

type ListTutorRow = {
  tutor_id: string;
  display_name: string;
  avatar_path: string | null;
  grade: number | null;
  school: string | null;
  county: string | null;
  bio: string | null;
  teaching_strengths: string[];
  teaching_style: string | null;
  explain_style: string | null;
  availability: string[];
  session_minutes: number[];
  max_students: number;
  active_students: number;
  accepting_students: boolean;
  subjects: unknown;
  lessons_completed: number;
  verified_minutes: number;
  interests: string[] | null;
  late_cancels_90d: number | null;
  total_count: number;
};

export function toDirectoryTutor(r: ListTutorRow): DirectoryTutor {
  const subjects = ((r.subjects as Record<string, unknown>[]) ?? []).map(
    (x): TutorSubject => ({
      subjectId: String(x.subject_id),
      slug: String(x.slug),
      name: String(x.name),
      family: String(x.family),
      ownLevel: x.own_level as Level,
      yearsPlaying: Number(x.years_playing),
      topEnsemble: String(x.top_ensemble),
      teachLevels: (x.teach_levels as Level[]) ?? [],
    }),
  );
  return {
    tutorId: r.tutor_id,
    displayName: r.display_name,
    availability: r.availability ?? [],
    teachingStrengths: r.teaching_strengths ?? [],
    teachingStyle: r.teaching_style,
    explainStyle: r.explain_style,
    sessionMinutes: r.session_minutes ?? [30, 45, 60],
    maxStudents: r.max_students,
    activeStudents: r.active_students,
    acceptingStudents: r.accepting_students,
    subjects,
    interests: r.interests ?? [],
    lateCancels: r.late_cancels_90d ?? 0,
    avatarPath: r.avatar_path,
    grade: r.grade,
    school: r.school,
    county: r.county,
    bio: r.bio,
    lessonsCompleted: r.lessons_completed,
    verifiedMinutes: r.verified_minutes,
  };
}

/** Candidate tutors for matching: everyone who teaches this exact instrument. */
export async function getCandidates(supabase: Supa, subjectId: string): Promise<DirectoryTutor[]> {
  const { data } = await supabase.rpc("list_tutors", { p_subject_ids: [subjectId], p_limit: 500 });
  return ((data ?? []) as ListTutorRow[]).map(toDirectoryTutor);
}

export async function getTutor(supabase: Supa, tutorId: string): Promise<DirectoryTutor | null> {
  const { data } = await supabase.rpc("list_tutors", { p_tutor: tutorId, p_limit: 1 });
  const row = (data as ListTutorRow[] | null)?.[0];
  return row ? toDirectoryTutor(row) : null;
}

export async function searchTutors(supabase: Supa, opts: { subjectIds?: string[]; search?: string; page: number; pageSize: number }) {
  const { data } = await supabase.rpc("list_tutors", {
    p_subject_ids: opts.subjectIds?.length ? opts.subjectIds : undefined,
    p_search: opts.search || undefined,
    p_limit: opts.pageSize,
    p_offset: (opts.page - 1) * opts.pageSize,
  });
  const rows = (data ?? []) as ListTutorRow[];
  return { tutors: rows.map(toDirectoryTutor), total: rows[0] ? Number(rows[0].total_count) : 0 };
}

/** Tutors a student is working with (a teachership): shown as "Your tutor" and requestable even when full. */
export async function getCurrentTutorIds(supabase: Supa, studentId: string): Promise<string[]> {
  const { data } = await supabase.from("teacherships").select("tutor_id").eq("student_id", studentId).eq("status", "active");
  return [...new Set((data ?? []).map((r) => r.tutor_id))];
}

/** Tutors a student went back to: two or more lessons that really happened. The matcher learns from these. */
export async function getKeptTutorIds(supabase: Supa, studentId: string): Promise<string[]> {
  const { data } = await supabase.from("sessions").select("tutor_id").eq("student_id", studentId).in("status", ["confirmed", "verified"]);
  const lessons = new Map<string, number>();
  for (const r of data ?? []) lessons.set(r.tutor_id, (lessons.get(r.tutor_id) ?? 0) + 1);
  return [...lessons].filter(([, n]) => n >= 2).map(([id]) => id);
}

/** Tutors a student has asked for a lesson and is still waiting on (not "Your tutor" yet). */
export async function getRequestedTutorIds(supabase: Supa, studentId: string): Promise<string[]> {
  const { data } = await supabase
    .from("sessions")
    .select("tutor_id")
    .eq("student_id", studentId)
    .eq("status", "pending")
    .gt("start_at", new Date().toISOString());
  return [...new Set((data ?? []).map((r) => r.tutor_id))];
}

export type MyTeachership = Database["public"]["Functions"]["my_teacherships"]["Returns"][number];

/** A family's tutors: one row per student and tutor working together. */
export async function getMyTeacherships(supabase: Supa): Promise<MyTeachership[]> {
  const { data } = await supabase.rpc("my_teacherships");
  return data ?? [];
}

/** How far ahead open times are offered (and looked up). */
export const OPEN_SLOT_DAYS = 14;

/** A student's own pending or booked lessons, so open times never collide with them. */
export function studentBusy(sessions: MySession[], studentId: string): BusyInterval[] {
  return sessions
    .filter((m) => m.student_id === studentId && (m.status === "pending" || m.status === "scheduled"))
    .map((m) => ({ start: m.start_at, end: m.end_at }));
}

/**
 * Requestable times for each tutor over the next two weeks (same rules as the
 * booking form, so a time shown on a card is a time the form offers). Looks up
 * at most `cap` tutors' busy times; the database re-checks on request.
 */
export async function getOpenSlotsByTutor(
  supabase: Supa,
  tutors: DirectoryTutor[],
  student: { availability: string[]; preferred_minutes: number } | undefined,
  busy: BusyInterval[],
  cap = 40,
): Promise<Map<string, OpenSlot[]>> {
  const from = new Date();
  const to = new Date(from.getTime() + (OPEN_SLOT_DAYS + 1) * 86400000);
  const picked = tutors.slice(0, cap);
  const busyRows = await Promise.all(
    picked.map((t) => supabase.rpc("tutor_busy_times", { p_tutor: t.tutorId, p_from: from.toISOString(), p_to: to.toISOString() })),
  );
  return new Map(
    picked.map((t, i) => [
      t.tutorId,
      openSlots({
        tutorAvailability: t.availability,
        studentAvailability: student?.availability ?? [],
        busy: [...(busyRows[i].data ?? []).map((b) => ({ start: b.start_at, end: b.end_at })), ...busy],
        minutes: defaultMinutes(t.sessionMinutes, student?.preferred_minutes),
        days: OPEN_SLOT_DAYS,
      }),
    ]),
  );
}

export type MySession = {
  id: string;
  status: string;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  subject_id: string;
  subject_name: string;
  tutor_id: string;
  tutor_name: string;
  tutor_avatar: string | null;
  student_id: string;
  student_name: string;
  student_grade: number;
  family_name: string;
  proposed_by: "family" | "tutor";
  proposal_round: number;
  request_note: string | null;
  decline_reason: string | null;
  cancel_reason: string | null;
  tutor_logged_at: string | null;
  tutor_log_note: string | null;
  family_responded_at: string | null;
  family_response_note: string | null;
  verified_at: string | null;
  review_note: string | null;
  verifier_org: string | null;
  /** The tutor's "what to practice" notes, left when logging the lesson. */
  practice_plan: string | null;
  /** When the Join button opens and closes (scheduled lessons only). The Meet link itself is never sent to the page. */
  join_opens_at: string | null;
  join_closes_at: string | null;
  /** Weekly series: which week this is, of how many. */
  series_id: string | null;
  series_index: number | null;
  series_size: number | null;
  /** Set on the one card that stands for a pending weekly request (see collapsePendingSeries). */
  pending_weeks?: number;
  pending_until?: string;
  my_side: "family" | "tutor";
  awaiting_me: boolean;
  thread_id: string | null;
  created_at: string;
  /** The family's check-in answer: was the tutor there? */
  family_attendance: "present" | "absent" | null;
  /** Tutor's own lessons only: whether they opened it from the site. */
  tutor_joined: boolean | null;
  /** Pending requests: when the person whose turn it is must answer by. */
  respond_by: string | null;
  booked_instantly: boolean;
  /** The lesson lengths this tutor offers (for suggesting or moving to another time). */
  offered_minutes: number[];
  /** A booked lesson someone asked to move: the new time, waiting for the other side. */
  move_start_at: string | null;
  move_minutes: number | null;
  move_proposed_by: "family" | "tutor" | null;
  move_note: string | null;
  move_respond_by: string | null;
};

export async function getMySessions(supabase: Supa, scope: "all" | "upcoming" | "action" | "history", limit = 100): Promise<MySession[]> {
  const { data } = await supabase.rpc("my_sessions", { p_scope: scope, p_limit: limit });
  return collapsePendingSeries((data ?? []) as MySession[]);
}

/**
 * A weekly request is answered as a whole, so its pending weeks show as one
 * card: the earliest week, carrying how many weeks are pending and the last
 * date. Booked weeks stay separate (each is logged and confirmed on its own).
 */
export function collapsePendingSeries(rows: MySession[]): MySession[] {
  const groups = new Map<string, MySession[]>();
  for (const r of rows) if (r.status === "pending" && r.series_id) groups.set(r.series_id, [...(groups.get(r.series_id) ?? []), r]);
  const out: MySession[] = [];
  for (const r of rows) {
    if (!(r.status === "pending" && r.series_id)) {
      out.push(r);
      continue;
    }
    const g = groups.get(r.series_id)!;
    const first = g.reduce((a, b) => (a.start_at <= b.start_at ? a : b));
    if (r.id !== first.id) continue;
    const last = g.reduce((a, b) => (a.start_at >= b.start_at ? a : b));
    out.push({ ...first, pending_weeks: g.length, pending_until: last.start_at });
  }
  return out;
}

export type MyThread = {
  id: string;
  tutor_id: string;
  tutor_name: string;
  tutor_avatar: string | null;
  tutor_status: string;
  student_id: string;
  student_name: string;
  family_name: string;
  last_message_at: string | null;
  last_body: string | null;
  last_kind: string | null;
  unread: boolean;
  my_side: "family" | "tutor";
};

export async function getMyThreads(supabase: Supa): Promise<MyThread[]> {
  const { data } = await supabase.rpc("my_threads");
  return (data ?? []) as MyThread[];
}

// ---------------------------------------------------------------------------
// Tutor side: the student directory
// ---------------------------------------------------------------------------
export interface DirectoryStudent extends StudentProfile {
  grade: number;
  county: string | null;
  tutorCount: number;
  connected: boolean;
  offeredAt: string | null;
}

type ListStudentRow = {
  student_id: string;
  first_name: string;
  grade: number;
  county: string | null;
  goals: string[];
  learning_style: string | null;
  explain_style: string | null;
  availability: string[];
  preferred_minutes: number;
  interests: string[];
  subjects: unknown;
  tutor_count: number;
  connected: boolean;
  offered_at: string | null;
  total_count: number;
};

function toDirectoryStudent(r: ListStudentRow): DirectoryStudent {
  const subjects = ((r.subjects as Record<string, unknown>[]) ?? []).map((x) => ({
    subjectId: String(x.subject_id),
    slug: String(x.slug),
    name: String(x.name),
    family: String(x.family),
    level: x.level as Level,
  }));
  return {
    id: r.student_id,
    firstName: r.first_name,
    grade: r.grade,
    county: r.county,
    goals: r.goals ?? [],
    learningStyle: r.learning_style,
    explainStyle: r.explain_style,
    availability: r.availability ?? [],
    preferredMinutes: r.preferred_minutes,
    interests: r.interests ?? [],
    subjects,
    tutorCount: r.tutor_count,
    connected: r.connected,
    offeredAt: r.offered_at,
  };
}

export async function listStudentsForTutor(supabase: Supa, opts: { subjectIds?: string[]; search?: string; limit?: number; offset?: number; studentId?: string } = {}) {
  const { data } = await supabase.rpc("list_students_for_tutor", {
    p_subject_ids: opts.subjectIds?.length ? opts.subjectIds : undefined,
    p_search: opts.search || undefined,
    p_limit: opts.limit ?? 500,
    p_offset: opts.offset ?? 0,
    p_student: opts.studentId,
  });
  const rows = (data ?? []) as ListStudentRow[];
  return { students: rows.map(toDirectoryStudent), total: rows[0] ? Number(rows[0].total_count) : 0 };
}

export type MyOffer = {
  id: string;
  tutor_id: string;
  tutor_name: string;
  tutor_avatar: string | null;
  student_id: string;
  student_name: string;
  subject_id: string;
  subject_name: string;
  note: string | null;
  created_at: string;
  thread_id: string | null;
};

export async function getMyOffers(supabase: Supa): Promise<MyOffer[]> {
  const { data } = await supabase.rpc("my_offers");
  return (data ?? []) as MyOffer[];
}

/** Tutor side: which connected students manage their own account ("student") vs a parent ("parent"). */
export async function getStudentKinds(supabase: Supa): Promise<Map<string, "student" | "parent">> {
  const { data } = await supabase.rpc("connected_student_kinds");
  return new Map((data ?? []).map((r) => [r.student_id, r.kind === "student" ? "student" : "parent"]));
}

/** How a tutor should refer to the other side of a conversation. */
export function contactLabel(studentName: string, kind: "student" | "parent" | undefined, parentFirst?: string | null) {
  return kind === "student"
    ? { title: studentName, sub: "Student (manages their own account; a parent can read every message)" }
    : { title: `${studentName}’s family`, sub: parentFirst ? `Parent: ${parentFirst}` : "Parent account" };
}

/** The practice board: a family's tasks and notes, or what a tutor wrote. Optionally one student or one lesson. */
export async function getMyPractice(supabase: Supa, opts: { studentId?: string; sessionId?: string } = {}): Promise<PracticeItem[]> {
  const { data } = await supabase.rpc("my_practice", { p_student: opts.studentId, p_session: opts.sessionId });
  return (data ?? []) as PracticeItem[];
}

/**
 * How many more lessons can be booked ahead, per tutor and student the viewer works with
 * ("tutorId:studentId" → 0–3). A pair with nothing upcoming isn't listed: it has all 3.
 */
export async function getBookingRoom(supabase: Supa): Promise<Map<string, number>> {
  const { data } = await supabase.rpc("my_booking_room");
  return new Map((data ?? []).map((r) => [`${r.tutor_id}:${r.student_id}`, r.room]));
}

/** Places left with one tutor (MAX_UPCOMING when nothing is booked). */
export const roomWith = (room: Map<string, number>, tutorId: string, studentId: string) => room.get(`${tutorId}:${studentId}`) ?? MAX_UPCOMING;

export type MyStudent = Database["public"]["Functions"]["my_students"]["Returns"][number];

/** A tutor's students, soonest next lesson first. */
export async function getMyStudents(supabase: Supa): Promise<MyStudent[]> {
  const { data } = await supabase.rpc("my_students");
  return data ?? [];
}

/** One tutor and student who can book, with what the "book the next one" nudges need. */
export interface BookPair extends Pair {
  studentId: string;
  /** First names. */
  student: string;
  tutorId: string;
  tutor: string;
  subjectId: string;
}

/**
 * Everyone the viewer can book with right now. Cached for the request: the menu, Home and Book all ask.
 * A tutor who is paused, or a student whose parent hasn't approved, has nobody to nudge.
 */
export const getBookPairs = cache(async (role: "family" | "tutor", me: string, myFirst: string): Promise<BookPair[]> => {
  const supabase = await createClient();
  const room = getBookingRoom(supabase);
  if (role === "tutor") {
    const [students, ahead] = await Promise.all([getMyStudents(supabase), room]);
    return students
      .filter((s) => s.teachership_status === "active" && s.subject_id)
      .map((s) => ({
        studentId: s.student_id,
        student: s.first_name,
        tutorId: me,
        tutor: myFirst,
        subjectId: s.subject_id,
        done: s.lessons_done,
        lastAt: s.last_lesson_at,
        matchedAt: s.started_at,
        ahead: Boolean(s.next_lesson_at) || ahead.has(`${me}:${s.student_id}`),
      }));
  }
  const [tutors, lessons, ahead] = await Promise.all([getMyTeacherships(supabase), getMySessions(supabase, "history", 500), room]);
  return tutors
    .filter((t) => !t.blocked)
    .map((t) => {
      const past = lessons.filter((l) => l.tutor_id === t.tutor_id && l.student_id === t.student_id);
      const ended = past.filter((l) => ["scheduled", "completed", "confirmed", "verified", "disputed"].includes(l.status)).map((l) => l.start_at);
      return {
        studentId: t.student_id,
        student: t.student_name,
        tutorId: t.tutor_id,
        tutor: t.tutor_name.split(" ")[0],
        subjectId: t.subject_id,
        done: past.filter((l) => ["completed", "confirmed", "verified"].includes(l.status)).length,
        lastAt: ended.sort().pop() ?? null,
        matchedAt: t.started_at,
        ahead: Boolean(t.next_lesson_at) || ahead.has(`${t.tutor_id}:${t.student_id}`),
      };
    });
});

// ---------------------------------------------------------------------------
// Updates (the bell)
// ---------------------------------------------------------------------------
/**
 * Unread messages a person wrote. A conversation also counts as unread when the site adds a note to it ("Maya proposed
 * a lesson"), even to the person who just did it, so that isn't a reason to say "Check here first".
 */
export const getUnreadFromPeople = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { count } = await supabase.from("updates").select("id", { count: "exact", head: true }).eq("kind", "message").is("read_at", null);
  return count ?? 0;
});

/** The viewer's updates, worded for them: unread first, then newest. */
export async function getMyUpdates(supabase: Supa, viewer: UpdateViewer, limit = 100): Promise<UpdateItem[]> {
  const { data } = await supabase.rpc("my_updates", { p_limit: limit });
  const now = new Date();
  return ((data ?? []) as UpdateRow[]).map((row) => ({
    id: row.id,
    unread: !row.read_at,
    when: formatRelative(row.updated_at, now),
    updatedAt: row.updated_at,
    area: row.area,
    view: (() => {
      const v = describeUpdate(row, viewer);
      return { ...v, href: safeUpdateHref(v.href) };
    })(),
  }));
}

/** Marks every update about one lesson seen (opening the lesson is seeing them). Never throws. */
export async function markLessonSeen(supabase: Supa, sessionId: string) {
  try {
    const { data } = await supabase.from("updates").select("id").is("read_at", null).eq("payload->>session_id", sessionId);
    if (data?.length) await supabase.rpc("mark_updates_read", { p_ids: data.map((u) => u.id) });
  } catch {
    // The badge catches up on the next visit.
  }
}

/** Marks a part of the site seen (visiting Lessons means you've seen lesson updates). Never throws. */
export async function markAreaSeen(supabase: Supa, area: "lessons" | "practice" | "hours") {
  try {
    await supabase.rpc("mark_updates_read", { p_area: area });
  } catch {
    // The badge catches up on the next visit.
  }
}
