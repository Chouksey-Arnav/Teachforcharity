/** Opening the lesson this many minutes after it starts is worth a second look. */
export const LATE_AFTER_MINUTES = 15;

export interface AttendanceEvidence {
  level: "both" | "late" | "one" | "none" | "unknown";
  /** Nothing here needs a second look before the hours are certified. */
  solid: boolean;
  label: string | null;
}

/**
 * What the site itself saw: when each side opened the lesson from it. This is
 * a hint for whoever certifies hours, not proof either way: a tutor can open
 * their own Google Meet room without the site, and the site can't see how
 * long a call lasted.
 */
export function attendanceEvidence(s: { start_at: string; tutor_joined_at?: string | null; family_joined_at?: string | null }): AttendanceEvidence {
  // The database is a step behind the site: say nothing rather than "nobody came".
  if (s.tutor_joined_at === undefined || s.family_joined_at === undefined) return { level: "unknown", solid: true, label: null };
  if (!s.tutor_joined_at && !s.family_joined_at) return { level: "none", solid: false, label: "Nobody opened it from the site" };
  if (!s.tutor_joined_at || !s.family_joined_at) return { level: "one", solid: false, label: `Only the ${s.tutor_joined_at ? "tutor" : "student"} opened it` };
  const late = (at: string) => Math.floor((Date.parse(at) - Date.parse(s.start_at)) / 60000);
  const [tutor, student] = [late(s.tutor_joined_at), late(s.family_joined_at)];
  const [tutorLate, studentLate] = [tutor > LATE_AFTER_MINUTES, student > LATE_AFTER_MINUTES];
  if (tutorLate && studentLate) return { level: "late", solid: false, label: `Tutor opened it ${tutor} min late, student ${student} min late` };
  if (tutorLate) return { level: "late", solid: false, label: `Tutor opened it ${tutor} min late` };
  if (studentLate) return { level: "late", solid: false, label: `Student opened it ${student} min late` };
  return { level: "both", solid: true, label: "Both opened it on time" };
}
