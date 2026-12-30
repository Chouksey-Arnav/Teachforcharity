/**
 * What a phone shows for an email we just sent, or null for emails that
 * shouldn't also buzz a phone. Notifications show on lock screens, so they
 * carry no message text, links to video calls, or anything beyond the email's
 * subject line.
 */
export interface PushContent {
  title: string;
  body: string;
  /** Same-origin path the notification opens. */
  url: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  tag: string;
  /** Tests only: the service worker reports this back to the open page once the notification is shown. */
  ack?: string;
}

type Payload = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : typeof v === "number" ? String(v) : "");
const uuid = /^[0-9a-f-]{36}$/;
/** The lesson's own page, which asks the question when there's one to answer. */
const lessonUrl = (p: Payload, tab = "upcoming") => (uuid.test(s(p.session_id)) ? `/dashboard/lessons/${s(p.session_id)}` : `/dashboard/lessons?tab=${tab}`);
const weekly = (p: Payload) => Number(p.weeks) > 1;

export function pushContent(template: string, p: Payload): PushContent | null {
  // Emails to a parent's own inbox about a student account (role "guardian") are not for this device's user.
  if (p.role === "guardian" || p.guardian === true) return null;
  switch (template) {
    case "new_message": {
      // One notification for the whole bundle (see private.run_update_emails), replacing the last one.
      const total = Number(p.total) || 1;
      const people = Array.isArray(p.threads) ? p.threads.length : 1;
      const sender = s(p.sender_name) || "your tutor";
      return {
        title: p.urgent
          ? `${sender}: message about your lesson`
          : p.booking
            ? `${sender}: message about booking`
          : total > 1
            ? `${total} new messages${people > 1 ? "" : ` from ${sender}`}`
            : `New message from ${sender}`,
        body: p.urgent ? "It’s about a lesson coming up soon. Tap to read." : p.booking ? "It’s about booking or changing a lesson. Tap to answer." : s(p.student_name) && people === 1 ? `About ${s(p.student_name)}’s lessons. Tap to read.` : "Tap to read.",
        url: uuid.test(s(p.thread_id)) ? `/dashboard/messages/${s(p.thread_id)}` : people > 1 ? "/dashboard/updates" : "/dashboard/messages",
        tag: "messages",
      };
    }
    case "staff_message":
      return {
        title: "New message from Teach for a Cause",
        body: "Tap to read and answer.",
        url: uuid.test(s(p.staff_thread_id)) ? `/dashboard/messages/staff/${s(p.staff_thread_id)}` : "/dashboard/messages",
        tag: "staff-messages",
      };
    case "practice_assigned":
      return {
        title: `New practice from ${s(p.tutor_name) || "your tutor"}`,
        body: p.self ? "It’s on your Practice board." : `For ${s(p.student_name)}. It’s on the Practice board.`,
        url: "/dashboard/practice",
        tag: "practice",
      };
    case "tutor_request":
      return {
        title: `${s(p.tutor_name) || "A tutor"} wants to teach ${p.self ? "you" : s(p.student_name)}`,
        body: `${s(p.subject)}. Tap to see who they are and answer.`,
        url: uuid.test(s(p.request_id)) ? `/dashboard/requests/${s(p.request_id)}` : "/dashboard#requests",
        tag: `ask:${s(p.request_id)}`,
      };
    case "match_made":
      return p.role === "tutor"
        ? {
            title: `You have a new student: ${s(p.student_name)}`,
            body: `${s(p.subject)}. Tap to say hello.`,
            url: uuid.test(s(p.thread_id)) ? `/dashboard/messages/${s(p.thread_id)}` : "/dashboard/my-students",
            tag: `match:${s(p.student_id)}`,
          }
        : { title: `${s(p.other_name)} is ${s(p.student_name)}’s tutor`, body: `${s(p.subject)}. Tap to pick a first lesson time.`, url: [p.tutor_id, p.student_id, p.subject_id].every((v) => uuid.test(s(v))) ? `/dashboard/tutors/${s(p.tutor_id)}?student=${s(p.student_id)}&subject=${s(p.subject_id)}` : "/dashboard/tutors", tag: `match:${s(p.tutor_id)}` };
    case "session_proposed":
      return {
        title: weekly(p) ? `Weekly ${s(p.subject)} lessons proposed` : `${s(p.subject)} lesson proposed`,
        body: `${s(p.tutor_name)} · ${weekly(p) ? s(p.weekly) : s(p.when)}. Tap to confirm or decline.`,
        url: lessonUrl(p, "action"),
        tag: `request:${s(p.session_id) || s(p.when)}`,
      };
    case "session_requested":
      return {
        title: weekly(p) ? `Weekly ${s(p.subject)} lessons requested` : `${s(p.subject)} lesson requested`,
        body: `${s(p.student_name)} · ${weekly(p) ? s(p.weekly) : s(p.when)}. Tap to confirm or decline.`,
        url: lessonUrl(p, "action"),
        tag: `request:${s(p.session_id) || s(p.when)}`,
      };
    case "session_countered":
      return {
        title: "A new time was suggested",
        body: `${s(p.other_name)} suggested ${weekly(p) ? s(p.weekly) : s(p.when)} for ${s(p.subject)}.`,
        url: lessonUrl(p, "action"),
        tag: `request:${s(p.session_id) || s(p.when)}`,
      };
    case "session_booked":
      return {
        title: weekly(p) ? "Weekly lessons booked" : "Lesson booked",
        body: `${s(p.subject)} · ${weekly(p) ? s(p.weekly) : s(p.when)}`,
        url: lessonUrl(p),
        tag: `request:${s(p.session_id) || s(p.when)}`,
      };
    case "session_moved": {
      const asked = p.outcome === "requested";
      const same = p.outcome === "declined" || p.outcome === "expired";
      return {
        title: asked ? `${s(p.other_name) || "They"} asked to move a lesson` : same ? "Lesson time stays the same" : "Lesson moved",
        body: asked || !same ? `${s(p.subject)} · ${asked ? "to " : "now "}${s(p.when)}` : `${s(p.subject)}${s(p.from) ? ` · still ${s(p.from)}` : ""}`,
        url: lessonUrl(p, asked ? "action" : "upcoming"),
        tag: `lesson:${s(p.session_id) || s(p.when)}`,
      };
    }
    case "session_declined":
      return { title: "Lesson request declined", body: `${s(p.subject)} · ${s(p.when)}`, url: lessonUrl(p, "history"), tag: `request:${s(p.session_id) || s(p.when)}` };
    case "session_cancelled":
      return {
        title: Number(p.count) > 1 ? `${s(p.count)} lessons cancelled` : "Lesson cancelled",
        body: `${s(p.subject)} with ${s(p.other_name)} · ${s(p.when)}`,
        url: Number(p.count) > 1 ? "/dashboard/lessons" : lessonUrl(p, "history"),
        tag: `lesson:${s(p.session_id) || s(p.when)}`,
      };
    case "session_reminder":
      return {
        title: `${s(p.subject)} lesson coming up`,
        body: `${s(p.when)}. The Join button appears 15 minutes before.`,
        url: lessonUrl(p),
        tag: `lesson:${s(p.session_id)}`,
      };
    case "rebook_reminder":
      return {
        title: `Time for ${p.self ? "your" : `${s(p.student_name)}’s`} next lesson`,
        body: `Nothing is booked with ${s(p.other_name) || "your tutor"} yet. Tap to pick a time.`,
        url: [p.tutor_id, p.student_id, p.subject_id].every((v) => uuid.test(s(v))) ? `/dashboard/tutors/${s(p.tutor_id)}?student=${s(p.student_id)}&subject=${s(p.subject_id)}#book` : "/dashboard/book",
        tag: `rebook:${s(p.tutor_id)}`,
      };
    case "session_confirm_request":
    case "confirm_reminder":
      return { title: `Did ${s(p.student_name)}’s lesson happen?`, body: "One tap to confirm, so the tutor’s hours count.", url: lessonUrl(p, "action"), tag: `confirm:${s(p.session_id)}` };
    case "log_reminder":
      return { title: `Log ${s(p.student_name)}’s lesson`, body: `${s(p.subject)} · ${s(p.when)}`, url: lessonUrl(p, "action"), tag: `log:${s(p.session_id) || s(p.when)}` };
    default:
      return null;
  }
}
