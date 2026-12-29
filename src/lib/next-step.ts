import { formatTime, formatWhen, startsIn } from "./time";

/**
 * The one thing to do next, for whoever is looking at Home. Pure, so every
 * case is tested, and so Home and the bar on every other page can't disagree.
 *
 * The order is what matters: a lesson that's open right now beats everything,
 * then whatever blocks lessons from happening at all, then someone waiting for
 * an answer, then booking, and only then "nothing to do".
 */
export type NextStepKey =
  // Something to do
  | "join" | "add-student" | "instrument" | "consent" | "times" | "meet" | "offer" | "answer" | "log" | "attendance" | "accepting" | "find" | "book"
  // Waiting on someone else, or all set
  | "parent" | "match" | "asked" | "ready";

export interface NextStep {
  key: NextStepKey;
  title: string;
  detail: string;
  href?: string;
  cta?: string;
  /** A quieter second way on. */
  more?: { href: string; label: string };
  /** What happens after this, in order. */
  todo?: string[];
  /** The lesson this is about. */
  lessonId?: string;
  /** Nothing for this person to do right now. */
  waiting?: boolean;
}

/** The parts of a lesson this needs (a MySession fits). */
export interface StepLesson {
  id: string;
  status: string;
  start_at: string;
  end_at: string;
  awaiting_me: boolean;
  subject_name: string;
  tutor_name: string;
  student_name: string;
  move_start_at: string | null;
}

export interface BookStep {
  title: string;
  detail: string;
  href: string;
  others: boolean;
}

export type Reader = "student" | "parent" | "tutor";

const JOIN_EARLY_MS = 15 * 60000;
const first = (name: string) => name.trim().split(/\s+/)[0] || "them";
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const joinOpens = (startAt: string) => formatTime(new Date(Date.parse(startAt) - JOIN_EARLY_MS));
const other = (l: StepLesson, reader: Reader) => (reader === "tutor" ? l.student_name : first(l.tutor_name));

/** What to do between booking a lesson and it counting. The same words after booking, on Home and on the lesson. */
export function afterBooked(startAt: string, reader: Reader, tutorFirst: string): string[] {
  const join = `At ${joinOpens(startAt)}, open this site and tap Open Google Meet. The button shows up on Home.`;
  if (reader === "tutor") return ["Nothing to send: your student joins with the Meet link you saved.", join, "When it’s over, tap “It happened” so your hours count."];
  if (reader === "parent") return ["Stay home or reachable by phone during the lesson.", join, `When it’s over, tell us if ${tutorFirst} was there. It’s one tap.`];
  return ["Have your instrument ready and a parent home or reachable.", join, `When it’s over, tell us if ${tutorFirst} was there. It’s one tap.`];
}

/** After asking for a time that the other side still has to accept. */
export function afterAsked(who: string): string[] {
  return [`${who} gets an email and says yes or suggests another time.`, "We email you the answer. You don’t need to keep checking.", "Once it’s booked, Home shows you when and how to join."];
}

/** Open right now, from 15 minutes before to the end. */
function joinStep(upcoming: StepLesson[], reader: Reader, now: number): NextStep | null {
  const l = upcoming.find((s) => s.status === "scheduled" && now >= Date.parse(s.start_at) - JOIN_EARLY_MS && now <= Date.parse(s.end_at));
  if (!l) return null;
  const started = now >= Date.parse(l.start_at);
  return {
    key: "join",
    lessonId: l.id,
    title: started ? "Your lesson is on right now" : `Your lesson starts at ${formatTime(l.start_at)}`,
    detail: `${l.subject_name} with ${other(l, reader)}. Tick the box, then open Google Meet.`,
  };
}

/** Someone is waiting for this person's answer. A request can run out, so it comes before a lesson that's already over. */
function answerStep(action: StepLesson[], reader: Reader, now: number): NextStep | null {
  const mine = action.filter((s) => s.awaiting_me);
  const ask = mine.find((s) => s.status === "pending") ?? mine.find((s) => s.status === "scheduled" && s.move_start_at && Date.parse(s.end_at) > now);
  if (ask) {
    const move = ask.status !== "pending";
    return {
      key: "answer",
      lessonId: ask.id,
      title: move ? `${other(ask, reader)} asked to move your lesson` : `${other(ask, reader)} asked for a lesson time`,
      detail: move ? `The new time is ${formatWhen(ask.move_start_at!)}. It stays where it is until you say yes.` : `${ask.subject_name}, ${formatWhen(ask.start_at)}. It isn’t booked until you answer.`,
      href: `/dashboard/lessons/${ask.id}`,
      cta: "Answer now",
    };
  }
  const over = mine.find((s) => Date.parse(s.end_at) <= now);
  if (!over) return null;
  return reader === "tutor"
    ? { key: "log", lessonId: over.id, title: `Did your lesson with ${over.student_name} happen?`, detail: "Log it now. Your hours can’t count until you do.", href: `/dashboard/lessons/${over.id}`, cta: "Log the lesson" }
    : { key: "attendance", lessonId: over.id, title: `Was ${first(over.tutor_name)} at the lesson?`, detail: "One tap. Your answer is how their volunteer hours count.", href: `/dashboard/lessons/${over.id}`, cta: "Answer now" };
}

/** Everyone has something booked or asked for: what's next is already on its way. */
function aheadStep(upcoming: StepLesson[], reader: Reader, now: number): NextStep | null {
  const next = upcoming.filter((s) => s.status === "scheduled" && Date.parse(s.end_at) > now).sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  if (next) {
    return {
      key: "ready",
      waiting: true,
      lessonId: next.id,
      title: `You’re booked: ${formatWhen(next.start_at)}`,
      detail: `${next.subject_name} with ${other(next, reader)}, ${startsIn(next.start_at, new Date(now))}. Here’s all that’s left:`,
      todo: afterBooked(next.start_at, reader, first(next.tutor_name)),
      ...(reader === "tutor" ? { more: { href: "/dashboard/profile#meet", label: "Check my Meet link" } } : {}),
    };
  }
  const asked = upcoming.find((s) => s.status === "pending" && !s.awaiting_me);
  if (!asked) return null;
  const who = other(asked, reader);
  return {
    key: "asked",
    waiting: true,
    lessonId: asked.id,
    title: `Waiting for ${who} to say yes`,
    detail: `You asked for ${formatWhen(asked.start_at)}. Nothing to do until ${who} answers.`,
    todo: afterAsked(who),
  };
}

const bookStep = (b: BookStep): NextStep => ({
  key: "book",
  title: b.title,
  detail: b.detail,
  href: b.href,
  cta: "Book your next session",
  ...(b.others ? { more: { href: "/dashboard/book", label: "Book with someone else" } } : {}),
});

// ---------------------------------------------------------------------------
// Tutor
// ---------------------------------------------------------------------------
export interface TutorSetup {
  status: string;
  hasTimes: boolean;
  hasMeet: boolean;
  parentApproved: boolean;
}

/** What keeps a tutor from teaching, that they can fix themselves. Null once both are in. */
export function tutorSetupStep(t: TutorSetup): NextStep | null {
  if (t.status !== "pending" && t.status !== "active") return null;
  if (!t.hasTimes) return { key: "times", title: "Add the times you’re free", detail: "Tap all that usually work. Students only see these times, and you can change them whenever you want." };
  if (!t.hasMeet) return { key: "meet", title: "Add your Google Meet link", detail: "Every lesson happens on this one link. You add it once and never have to send it to anyone." };
  return null;
}

/** Null means nothing here applies: the account check is running, or the account is paused (Home says so itself). */
export function tutorNextStep(
  t: TutorSetup & { accepting: boolean; canRequest: boolean; hasStudent: boolean; action: StepLesson[]; upcoming: StepLesson[]; book: BookStep | null },
  now = Date.now(),
): NextStep | null {
  const live = joinStep(t.upcoming, "tutor", now);
  if (live) return live;
  const setup = tutorSetupStep(t);
  if (setup) return setup;
  if (t.status === "pending" && !t.parentApproved)
    return { key: "parent", waiting: true, title: "Ask your parent to approve you", detail: "Your part is done. They tap one button in the email we sent, and then students can find you." };
  if (t.status !== "active") return null;
  const answer = answerStep(t.action, "tutor", now);
  if (answer) return answer;
  if (!t.hasStudent) {
    if (!t.accepting) return { key: "accepting", title: "Turn on “Taking new students”", detail: "It’s off, so nobody can be matched with you. Tick “Accepting new students” and save.", href: "/dashboard/profile#teaching", cta: "Turn it on" };
    return t.canRequest
      ? { key: "find", title: "Get your first student", detail: "See who still needs a tutor for your instrument, and tap to ask. They say yes or no by email.", href: "/dashboard/find-students", cta: "See students" }
      : { key: "match", waiting: true, title: "We’re finding you a student", detail: "The program team matches you with someone who plays your instrument. We’ll email you, so there’s nothing to do." };
  }
  if (t.book) return bookStep(t.book);
  return aheadStep(t.upcoming, "tutor", now);
}

// ---------------------------------------------------------------------------
// Families: a parent, or a student with their own account
// ---------------------------------------------------------------------------
export interface StepStudent {
  id: string;
  name: string;
  hasInstrument: boolean;
  approved: boolean;
  hasTimes: boolean;
}

/**
 * What keeps every student in the family from having lessons. One student
 * being ready is enough: a second child still waiting for approval must not
 * hide the first child's lessons.
 */
export function familySetupStep(f: { isStudent: boolean; students: StepStudent[] }): NextStep | null {
  if (!f.students.length) return f.isStudent ? null : { key: "add-student", title: "Add your student", detail: "Their first name, grade and instrument. It takes about a minute.", href: "/dashboard/students/new", cta: "Add a student" };
  if (f.students.some((s) => s.approved && s.hasInstrument)) return null;
  const unapproved = f.students.filter((s) => !s.approved);
  if (unapproved.length === f.students.length)
    return f.isStudent
      ? { key: "parent", waiting: true, title: "Ask your parent to approve you", detail: "They tap one button in the email we sent, and then we can find you a tutor." }
      : { key: "consent", title: `Approve lessons for ${list(unapproved.map((s) => s.name))}`, detail: "Read the short list and tap once. Nothing can be booked until you do.", href: "/dashboard/students", cta: "Review and approve" };
  return { key: "instrument", title: f.isStudent ? "Tell us what you play" : `Tell us what ${f.students.find((s) => s.approved)!.name} plays`, detail: "We only match with tutors who teach the same instrument.", href: "/dashboard/students", cta: "Add an instrument" };
}

export function familyNextStep(
  f: {
    isStudent: boolean;
    students: StepStudent[];
    /** First names of tutors asking to teach. */
    offers: string[];
    matched: boolean;
    selfMatching: boolean;
    action: StepLesson[];
    upcoming: StepLesson[];
    book: BookStep | null;
  },
  now = Date.now(),
): (NextStep & { studentId?: string }) | null {
  const reader: Reader = f.isStudent ? "student" : "parent";
  const live = joinStep(f.upcoming, reader, now);
  if (live) return live;
  const setup = familySetupStep(f);
  if (setup) return setup;
  const answer = answerStep(f.action, reader, now);
  if (answer) return answer;
  if (f.offers.length)
    return { key: "offer", title: f.offers.length === 1 ? `${f.offers[0]} wants to be your tutor` : `${f.offers.length} tutors want to teach you`, detail: "Say yes and you can book a lesson right away.", href: "#requests", cta: "See and answer" };
  if (!f.matched) {
    if (f.selfMatching) return { key: "find", title: "Pick a tutor", detail: "Everyone here teaches the same instrument. Tap a time to ask for a lesson.", href: "/dashboard/tutors", cta: "See tutors" };
    const ready = f.students.filter((s) => s.approved && s.hasInstrument);
    const who = f.isStudent ? "you" : list(ready.map((s) => s.name));
    const noTimes = ready.find((s) => !s.hasTimes);
    if (noTimes)
      return { key: "times", studentId: noTimes.id, title: f.isStudent ? "When are you usually free?" : `When is ${noTimes.name} usually free?`, detail: `We’re finding ${who} a tutor. This helps us pick one whose times fit.` };
    return { key: "match", waiting: true, title: `We’re finding ${who} a tutor`, detail: "We’ll email you as soon as there’s a match, so there’s nothing to do right now." };
  }
  if (f.book) return bookStep(f.book);
  return aheadStep(f.upcoming, reader, now);
}
