/**
 * Plain-English wording for the activity log, so a person can read it at a
 * glance. Unknown actions fall back to a tidied version of the raw name.
 */
const ACTIONS: Record<string, string> = {
  "account.created": "Account created",
  "account.email_changed": "Email address changed",
  "account.erase": "Account erased",
  "account.expired_without_consent": "Student account removed (no parent consent in time)",
  "account.onboarded": "Finished signing up",
  "admin.login": "Admin signed in",
  "admin.registered": "Admin account created",
  "admin.switch_in": "Switched to the admin console",
  "admin.switch_out": "Switched to their tutor account",
  "admin.logout": "Admin signed out",
  "admin.login_failed": "Admin sign-in failed",
  "admin.password_ok": "Admin password entered correctly",
  "admin.password_failed": "Wrong admin password entered",
  "admin.waitlist_remove": "Removed from the waitlist",
  "auth.bot_blocked": "Bot stopped from emailing a stranger",
  "auth.new_device": "Signed in on a new device",
  "auth.password_reset": "Password reset",
  "auth.sign_in": "Signed in",
  "auth.sign_in_failed": "Sign-in failed",
  "auth.sign_out": "Signed out",
  "auth.sign_out_everywhere": "Signed out on every device",
  "comms.admin_send": "Program message sent",
  "comms.family_send": "Family replied to the program",
  "comms.family_block": "Family message held back",
  "consent.signed": "Parent consent signed",
  "consent.signed_by_link": "Parent consent signed from the email link",
  "consent.revoked": "Parent consent withdrawn",
  "consent.verified": "Parent consent verified",
  "consent.not_verified": "Parent consent could not be verified",
  "contact.submit": "Contact form message received",
  "contact.status": "Contact message status changed",
  "guardian.invited": "Parent invited",
  "hours.verify": "Volunteer hours verified",
  "hours.reject": "Volunteer hours rejected",
  "incident.report": "Safety report filed",
  "incident.update": "Safety report updated",
  "interest.join": "Joined an interest list",
  "interest.leave": "Left an interest list",
  "lesson.attendance": "Lesson attendance recorded",
  "lesson.booked_instantly": "Lesson booked",
  "lesson.confirmed_by_link": "Lesson confirmed from the email link",
  "lesson.joined": "Joined a lesson",
  "lesson.moved": "Lesson moved",
  "lesson.proposed": "Lesson time proposed",
  "lesson.ics": "Calendar file downloaded",
  "email.test_sent": "Test email sent from Settings",
  "email.test_failed": "Test email failed to send",
  "email.backup_used": "Main email sender failed, so the backup sent it",
  "email.code_failed": "Sign-in code email failed to send",
  "message.hide": "Message hidden",
  "message.unhide": "Message shown again",
  "outreach.import": "Form sign-ups imported",
  "outreach.contact_added": "Form sign-up added by hand",
  "outreach.contact_deleted": "Form sign-up removed",
  "outreach.send": "Email sent to form sign-ups",
  "outreach.test": "Test email sent to the admin",
  "parent_invite.sent": "Parent invite emailed",
  "parent_invite.link": "Parent invite link made",
  "partner.save": "Partner details saved",
  "partner.current": "Current partner changed",
  "safety.flag": "Message flagged by the safety scan",
  "safety.flag_review": "Safety flag reviewed",
  "safety.practice_hidden": "Practice post hidden",
  "safety.practice_restored": "Practice post shown again",
  "session.resolve_dispute": "Lesson dispute resolved",
  "settings.update": "Program settings changed",
  "student.created": "Student added",
  "student.deactivated": "Student paused",
  "student.reactivated": "Student turned back on",
  "match.made": "Student matched with a tutor",
  "match.ended": "Match ended by the program",
  "teachership.ended": "Tutor and student pairing ended",
  "tutor.account_check": "Tutor account check ran",
  "tutor.activated": "Tutor activated",
  "tutor.guardian_requested": "Tutor asked a parent for approval",
  "tutor.guardian_approved": "Parent approved a tutor",
  "tutor.guardian_changed": "Tutor’s parent contact changed",
  "tutor.guardian_withdrew": "Parent withdrew tutor approval",
  "tutor.parent_reminded": "Tutor’s parent reminded",
  "tutor.offer": "Tutor offer sent",
  "tutor.request": "Tutor asked to teach a student",
  "tutor.request_accepted": "Student said yes to a tutor",
  "tutor.request_declined": "Student said not now to a tutor",
  "tutor.status": "Tutor status changed",
  "tutor.verify_code": "Tutor verification code used",
  "user.role": "Account role changed",
};

export function describeAction(action: string): string {
  const known = ACTIONS[action];
  if (known) return known;
  const [ns, rest] = action.split(".");
  if (!rest) return action.replace(/_/g, " ");
  const tidy = `${ns.replace(/_/g, " ")} ${rest.replace(/_/g, " ")}`;
  return tidy[0].toUpperCase() + tidy.slice(1);
}

const KEYS: Record<string, string> = {
  caller: "visitor code",
  recipients: "people",
  audience: "sent to",
  subject: "subject",
  result: "result",
  added: "added",
  updated: "updated",
  skipped: "skipped",
  role: "role",
  kind: "account type",
  email: "email",
  from: "from",
  to: "to",
  grade: "grade",
  status: "status",
  reason: "reason",
  form: "form",
  minutes: "minutes",
  provider: "sent with",
  purpose: "for",
  ip: "IP address",
  severity: "severity",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function plainValue(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") return v.toLocaleString("en-US");
  if (typeof v === "string") {
    if (UUID.test(v)) return null; // ids mean nothing to a person; the row links to the person instead
    return v.length > 80 ? `${v.slice(0, 77)}…` : v;
  }
  if (Array.isArray(v)) {
    const parts = v.map(plainValue).filter((x): x is string => !!x);
    if (!parts.length) return v.length ? `${v.length} item${v.length === 1 ? "" : "s"}` : null;
    return parts.length > 3 ? `${parts.slice(0, 3).join(", ")} and ${parts.length - 3} more` : parts.join(", ");
  }
  if (typeof v === "object") {
    const inner = Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => {
        const val = plainValue(x);
        return val ? `${KEYS[k] ?? k.replace(/_/g, " ")} ${val}` : null;
      })
      .filter(Boolean);
    return inner.length ? inner.join(", ") : null;
  }
  return String(v);
}

/** The event's details as "label: value" pairs a person can read. */
export function describeDetails(data: unknown, max = 5): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  return Object.entries(data as Record<string, unknown>)
    .filter(([k]) => k !== "ids")
    .map(([k, v]) => {
      const val = plainValue(v);
      return val ? `${KEYS[k] ?? k.replace(/_/g, " ")}: ${val}` : null;
    })
    .filter(Boolean)
    .slice(0, max)
    .join(" · ");
}

const TEMPLATES: Record<string, string> = {
  session_proposed: "Lesson time proposed",
  session_requested: "Lesson requested",
  session_countered: "New lesson time suggested",
  session_booked: "Lesson booked",
  session_expired: "Lesson request expired",
  session_nudge: "Lesson request reminder",
  session_moved: "Lesson moved",
  teachership_ended: "Tutor pairing ended",
  match_made: "Matched with a tutor",
  staff_message: "Message from the program",
  staff_reply: "Someone answered the program",
  session_reminder: "Lesson reminder",
  rebook_reminder: "Reminder to book the next lesson",
  session_declined: "Lesson declined",
  session_cancelled: "Lesson cancelled",
  session_confirm_request: "Please confirm the lesson",
  confirm_reminder: "Lesson confirmation reminder",
  log_reminder: "Log the lesson reminder",
  new_message: "New message",
  practice_assigned: "Practice assigned",
  consent_receipt: "Parent consent receipt",
  parent_invite: "Parent invite",
  tutor_guardian_request: "Tutor asks a parent for approval",
  tutor_guardian_reminder: "Reminder to a tutor: ask your parent",
  tutor_guardian_approved: "Parent approved the tutor",
  tutor_guardian_withdrew: "Parent withdrew tutor approval",
  waitlist_match: "Waitlist match",
  interest_match: "Interest list match",
  contact_message: "Contact form message",
  weekly_digest: "Weekly summary",
  tutor_guardian_notice: "Notice to a tutor’s parent",
  tutor_pending_review: "Tutor waiting for review",
  tutor_account_check: "Tutor account check",
  tutor_status_changed: "Tutor status changed",
  hours_verified: "Volunteer hours verified",
  hours_rejected: "Volunteer hours rejected",
  session_disputed: "Lesson disputed",
  incident_reported: "Safety report (to the team)",
  incident_received: "Safety report received (to the reporter)",
  verification_code: "Verification code",
  account_exists: "Account already exists",
  new_sign_in: "New sign-in alert",
  guardian_invite: "Parent invite",
  student_consent_reminder: "Reminder to a student: ask your parent",
  guardian_link: "Parent link",
  guardian_approved: "Parent approved",
  student_account_expired: "Student account expired",
  tutor_offer: "Tutor offer",
  tutor_request: "Tutor asks to teach a student",
  safety_flag: "Safety flag alert",
  student_account_deleted: "Student account deleted",
  account_deleted_by_guardian: "Account deleted by a parent",
  form_outreach: "Email to form sign-ups",
  test: "Test email",
};

/** An email template's name in plain English ("Email to form sign-ups"). */
export function describeTemplate(template: string): string {
  return TEMPLATES[template] ?? template.replace(/_/g, " ");
}
