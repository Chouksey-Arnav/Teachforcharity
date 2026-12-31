import { describe, expect, it, vi } from "vitest";
import { verifyAnswerToken, verifyRequestToken } from "../links";
import { renderEmail } from "./templates";

const evil = `<script>alert("x")</script>`;
const base = {
  recipient_first: evil, student_name: evil, other_name: evil, subject: "Clarinet", when: "Thursday, October 2 at 7:00 PM ET",
  minutes: 45, note: evil, reason: evil, session_id: "00000000-0000-0000-0000-000000000001", thread_id: "t-1",
  meet_url: "https://meet.google.com/abc-defg-hij", start_iso: "2026-10-02T23:00:00Z", end_iso: "2026-10-02T23:45:00Z",
  role: "family", student_grade: 7, family_first: "Pat", guardian_name: evil, guardian_phone: "919-555-0100",
  version: "v1", signed_at: "now", tutor_name: evil, tutor_email: "t@example.test", status: "active", lessons: 2,
  category: "safety", reporter_role: "family", auto_paused: true, incident_id: "i-1", sender_name: evil, grade: 11, school: evil,
};

const TEMPLATES = [
  "session_requested", "session_countered", "session_booked", "session_reminder", "session_declined", "session_cancelled",
  "session_confirm_request", "confirm_reminder", "log_reminder", "new_message", "consent_receipt", "tutor_guardian_notice",
  "tutor_pending_review", "tutor_status_changed", "hours_verified", "hours_rejected", "session_disputed",
  "incident_reported", "incident_received", "new_sign_in",
  "tutor_guardian_request", "tutor_guardian_reminder", "tutor_guardian_approved", "tutor_guardian_withdrew", "waitlist_match", "weekly_digest",
  "practice_assigned", "session_expired", "session_nudge", "session_moved", "teachership_ended", "match_made", "tutor_request",
  "rebook_reminder",
];

describe("renderEmail", () => {
  it.each(TEMPLATES)("%s renders and escapes user content", (t) => {
    const r = renderEmail(t, base);
    expect(r).not.toBeNull();
    expect(r!.subject.length).toBeGreaterThan(3);
    expect(r!.html).not.toContain("<script>");
    expect(r!.html).toContain("&lt;script&gt;");
    expect(r!.text.length).toBeGreaterThan(10);
  });

  it("tells a parent which child's account signed in, and doesn't offer them a password reset", () => {
    const r = renderEmail("new_sign_in", { ...base, guardian: true, student_name: "Leo", device: "Chrome on iPhone" })!;
    expect(r.subject).toContain("New sign-in");
    expect(r.text).toContain("Leo’s account");
    expect(r.text).toContain("Chrome on iPhone");
    expect(r.html).not.toContain("forgot-password");
  });

  it("parent invites escape the child's name and note, link to the invitation page and keep the child's details out of the footer", () => {
    const r = renderEmail("parent_invite", { child_first: evil, parent_email: "mom@example.test", has_account: false, note: evil, token: "ab".repeat(32) })!;
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain(`/invite/${"ab".repeat(32)}`);
    expect(r.text).toContain("wrote you a note");
    const plain = renderEmail("parent_invite", { child_first: "Leo", parent_email: "mom@example.test", has_account: false, note: null, token: "cd".repeat(32) })!;
    expect(plain.text).not.toContain("wrote you a note");
    // Emails queued before invitation pages existed still work.
    const legacy = renderEmail("parent_invite", { child_first: "Leo", parent_email: "mom@example.test", has_account: false })!;
    expect(legacy.html).toContain("/signup?role=family&amp;email=mom%40example.test");
    const existing = renderEmail("parent_invite", { child_first: "Leo", parent_email: "mom@example.test", has_account: true })!;
    expect(existing.html).toContain("/dashboard/students/new");
  });

  it("a tutor's request gives the student their own signed link, and their parent the same buttons on theirs", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    const p = { ...base, student_name: "Leo", tutor_name: "Maya R.", note: null, request_id: "00000000-0000-0000-0000-000000000009" };
    const student = renderEmail("tutor_request", { ...p, self: true })!;
    expect(student.subject).toBe("Maya R. would like to teach you Clarinet");
    const token = decodeURIComponent(/\/request\/([^"\s]+)/.exec(student.html)![1]);
    expect(verifyRequestToken(token)).toEqual({ ok: true, id: p.request_id });
    expect(renderEmail("tutor_request", { ...p, self: false })!.subject).toContain("teach Leo Clarinet");
    const parent = renderEmail("tutor_request", { ...p, guardian: true })!;
    expect(parent.html).toMatch(/\/request\/[^"]+\?for=parent"/);
    expect(parent.text).toContain("The first answer counts");
    vi.unstubAllEnvs();
  });

  it("every lesson question carries a signed Confirm or decline link for the person it's sent to, and nobody else's", () => {
    const session_id = "00000000-0000-0000-0000-000000000007";
    const p = { ...base, student_name: "Leo", tutor_name: "Maya R.", other_name: "Maya R.", session_id, respond_by: "Wed 5 PM", from: "Thu 5 PM" };
    const cases: [string, Record<string, unknown>, string][] = [
      ["session_proposed", {}, "family"],
      ["session_proposed", { guardian: true }, "guardian"],
      ["session_requested", {}, "tutor"],
      ["session_countered", { role: "family" }, "family"],
      ["session_countered", { role: "tutor" }, "tutor"],
      ["session_countered", { guardian: true }, "guardian"],
      ["session_nudge", { role: "tutor" }, "tutor"],
      ["session_nudge", { guardian: true, move: true }, "guardian"],
      ["session_moved", { outcome: "requested", role: "family" }, "family"],
      ["session_moved", { outcome: "requested", guardian: true }, "guardian"],
    ];
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    for (const [t, extra, side] of cases) {
      const token = decodeURIComponent(/\/lesson\/([^"\s]+)/.exec(renderEmail(t, { ...p, role: undefined, ...extra })!.html)![1]);
      expect(verifyAnswerToken(token), `${t} ${side}`).toEqual({ ok: true, id: session_id, side });
    }
    // Emails queued before the side was known, and a site without the key: the signed-in page instead.
    expect(renderEmail("session_countered", { ...p, role: undefined })!.html).toContain(`/dashboard/lessons/${session_id}"`);
    vi.unstubAllEnvs();
    expect(renderEmail("session_proposed", p)!.html).toContain(`/dashboard/lessons/${session_id}"`);
    // A parent of a student with their own account has no sign-in to be sent to.
    expect(renderEmail("session_proposed", { ...p, guardian: true })!.html).not.toContain("/dashboard/lessons/");
  });

  it("matches point the tutor at the student's messages and the family at the tutor's open times", () => {
    const tutor = renderEmail("match_made", { ...base, role: "tutor", student_name: "Leo" })!;
    expect(tutor.subject).toBe("You have a new student: Leo");
    expect(tutor.html).toContain("/dashboard/messages/t-1");
    const family = renderEmail("match_made", { ...base, role: "family", student_name: "Leo", other_name: "Maya R.", tutor_id: "tu-1", student_id: "s-1", subject_id: "sub-1" })!;
    expect(family.html).toContain("/dashboard/tutors/tu-1?student=s-1&amp;subject=sub-1");
    const parent = renderEmail("match_made", { ...base, role: "guardian", guardian: true, student_name: "Leo", other_name: "Maya R." })!;
    expect(parent.text).toContain("Maya R.");
    expect(parent.html).not.toContain("/dashboard/tutors/");
  });

  it("program messages are never quoted in the email, except the copy to a tutor's parent", () => {
    const person = renderEmail("staff_message", { recipient_first: "Pat", student_name: "Leo", staff_thread_id: "th-9", body: "secret text" })!;
    expect(person.text).not.toContain("secret text");
    expect(person.html).toContain("/dashboard/messages/staff/th-9");
    const parent = renderEmail("staff_message", { recipient_first: "Gale", guardian: true, tutor_first: "Maya", body: `Line one\n${evil}` })!;
    expect(parent.html).toContain("Line one<br>&lt;script&gt;");
  });

  it("a message to a parent without an account carries its text and a way to answer", () => {
    const p = { recipient_first: "Gale", guardian: true, direct: true, child_first: "Maya", body: `Line one\n${evil}` };
    vi.stubEnv("EMAIL_REPLY_TO", "");
    const r = renderEmail("staff_message", p)!;
    expect(r.subject).toBe("A message from Teach for a Cause");
    expect(r.html).toContain("Line one<br>&lt;script&gt;");
    expect(r.html).toContain("/contact");
    expect(r.text).toContain("as Maya’s parent");
    expect(r.replyTo).toBeUndefined();
    expect(r.text).not.toContain("reply to this email");
    vi.stubEnv("EMAIL_REPLY_TO", "hello@example.org");
    expect(renderEmail("staff_message", p)!.replyTo).toBe("hello@example.org");
    vi.unstubAllEnvs();
  });

  it("a match the program ended doesn't blame the other person", () => {
    const r = renderEmail("teachership_ended", { ...base, by: "program", other_name: "Maya R.", student_name: "Leo", cancelled: 2, reason: "" })!;
    expect(r.text).toContain("The program team ended the match between Leo and Maya R.");
    expect(r.text).not.toContain("Maya R. stopped");
  });

  it("consent receipts never promise a phone call", () => {
    const r = renderEmail("consent_receipt", { ...base, verification: true })!;
    expect(r.text).not.toMatch(/will call you|phone check/i);
    expect(r.text).toContain("unlocked");
  });

  it("a code is always a code, even when someone picks sign in instead of sign up (or the other way round)", () => {
    const fresh = renderEmail("verification_code", { code: "012345", purpose: "signin", mixup: "new_here" })!;
    const known = renderEmail("verification_code", { code: "012345", purpose: "signup", mixup: "has_account" })!;
    for (const r of [fresh, known]) {
      expect(r.subject).toContain("012345");
      expect(r.text).toContain("012345");
      expect(r.html).toContain("012345");
      expect(r.html + r.text).not.toMatch(/hopefully you/i);
    }
    expect(fresh.text).toMatch(/no account with this email yet/);
    expect(known.text).toMatch(/signs you in/);
  });

  it("asks for the next lesson in words for whoever reads it, and never mentions paying", () => {
    const p = { recipient_first: "Leo", student_name: "Leo", other_name: "Maya R.", subject: "Clarinet", lessons: 1, self: true, tutor_id: "t1", student_id: "s1", subject_id: "c1" };
    const student = renderEmail("rebook_reminder", p)!;
    expect(student.subject).toBe("Ready for your next lesson with Maya?");
    expect(student.text).toContain("You had a great first lesson with Maya. Let’s do another one!");
    expect(student.html).toContain("/dashboard/tutors/t1?student=s1&amp;subject=c1#book");
    const parent = renderEmail("rebook_reminder", { ...p, recipient_first: "Dana", self: false, lessons: 4 })!;
    expect(parent.subject).toBe("Ready for Leo's next lesson with Maya?");
    expect(parent.text).toContain("Leo had a great fourth lesson with Maya.");
    // A parent whose child has their own account can't sign in to book: no button that leads to a sign-in page.
    const guardian = renderEmail("rebook_reminder", { ...p, recipient_first: "Dana", guardian: true })!;
    expect(guardian.subject).toBe("Leo has no next lesson booked yet");
    expect(guardian.html).not.toContain("/dashboard/tutors/");
    for (const r of [student, parent, guardian]) expect(r.text).not.toMatch(/\bpaid\b|\bpay\b/i);
  });

  it("never puts the Meet link in lesson emails or calendar invites, even if one is passed", () => {
    for (const t of ["session_booked", "session_reminder"]) {
      const r = renderEmail(t, base)!;
      expect(r.html).not.toContain("meet.google.com");
      expect(r.text).not.toContain("meet.google.com");
      for (const a of r.attachments ?? []) expect(Buffer.from(a.content, "base64").toString()).not.toContain("meet.google.com");
    }
  });

  it("weekly series emails describe every week and attach one calendar event per lesson", () => {
    const dates = [0, 7, 14, 21].map((d, i) => ({
      start_iso: new Date(Date.UTC(2026, 9, 1 + d, 21)).toISOString(),
      end_iso: new Date(Date.UTC(2026, 9, 1 + d, 21, 45)).toISOString(),
      session_id: `s-${i}`,
    }));
    const series = { ...base, weeks: 4, weekly: "Thursdays at 5:00 PM ET", until: "Thursday, October 22 at 5:00 PM ET", dates };
    const booked = renderEmail("session_booked", series)!;
    expect(booked.subject).toBe("Booked: 4 weekly Clarinet lessons, Thursdays at 5:00 PM ET");
    expect(booked.text).toContain("Thursdays at 5:00 PM ET, 4 weeks");
    const ics = Buffer.from(booked.attachments![0].content, "base64").toString();
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics).toContain("UID:s-3@teachforacause");
    expect(renderEmail("session_requested", series)!.subject).toContain("weekly Clarinet lessons");
    expect(renderEmail("session_cancelled", { ...base, count: 3 })!.subject).toContain("3 Clarinet lessons");
  });

  it("confirmation emails carry a signed one-tap link and the practice notes", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
    const r = renderEmail("session_confirm_request", { ...base, session_id: "0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a", practice: "Scales in F, 10 min a day" })!;
    expect(r.html).toMatch(/\/confirm\/0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a\.\d+\./);
    expect(r.text).toContain("Scales in F, 10 min a day");
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const own = renderEmail("session_confirm_request", { ...base, self: true, session_id: "0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a" })!;
    expect(own.subject).toBe("Did your lesson happen?");
    // An hour after the session, with nothing logged: don't say the tutor logged it.
    expect(own.text).toContain("logged your");
    const ended = renderEmail("session_confirm_request", { ...base, self: true, logged: false, session_id: "0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a" })!;
    expect(ended.text).toContain("is over");
    expect(ended.text).not.toContain("logged");
    const plain = renderEmail("confirm_reminder", { ...base, session_id: "0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a" })!;
    expect(plain.html).not.toContain("/confirm/");
    expect(plain.html).toContain("/dashboard/lessons");
  });

  it("the weekly summary lists lessons, practice and what needs confirming", () => {
    const r = renderEmail("weekly_digest", {
      recipient_first: "Dana", student_name: "Leo", messages: 3, to_confirm: 1,
      past: [{ when: "Thu, Oct 1 at 5:00 PM ET", subject: "Clarinet", tutor: "Maya R.", status: "completed", practice: "Long tones" }],
      upcoming: [{ when: "Thu, Oct 8 at 5:00 PM ET", subject: "Clarinet", tutor: "Maya R." }],
    })!;
    expect(r.text).toContain("waiting for your confirmation");
    expect(r.text).toContain("Long tones");
    expect(r.text).toContain("Coming up: Clarinet with Maya R.");
    expect(r.text).toContain("1 lesson needs your confirmation");
  });

  it("bundles unread conversations into one message email", () => {
    const one = renderEmail("new_message", { recipient_first: "Pat", total: 3, threads: [{ sender_name: "Maya P.", student_name: "Leo", thread_id: "t1", count: 3 }], thread_id: "t1" })!;
    expect(one.subject).toBe("3 new messages from Maya P.");
    expect(one.html).toContain("/dashboard/messages/t1");
    const two = renderEmail("new_message", {
      recipient_first: "Pat", total: 5,
      threads: [{ sender_name: "Maya P.", student_name: "Leo", thread_id: "t1", count: 4 }, { sender_name: "Sam L.", student_name: "Leo", thread_id: "t2", count: 1 }],
    })!;
    expect(two.subject).toBe("5 new messages from 2 people");
    expect(two.text).toContain("Maya P.: 4 messages");
    expect(two.text).toContain("Sam L.: 1 message");
    expect(two.html).toContain("/dashboard/updates");
    const urgent = renderEmail("new_message", { recipient_first: "Pat", total: 1, urgent: true, threads: [{ sender_name: "Maya P.", student_name: "Leo", thread_id: "t1", count: 1 }] })!;
    expect(urgent.subject).toBe("Maya P. sent a message about your lesson");
    const booking = renderEmail("new_message", { recipient_first: "Pat", total: 1, booking: true, urgent: false, threads: [{ sender_name: "Maya P.", student_name: "Leo", thread_id: "t1", count: 1 }] })!;
    expect(booking.subject).toBe("Maya P. sent a message about booking");
    expect(booking.html).toContain("/dashboard/messages/t1");
    expect(booking.html).not.toContain("coming up soon");
    // Rows queued before the bundling change still render.
    expect(renderEmail("new_message", { sender_name: "Maya P.", student_name: "Leo", thread_id: "t1" })!.subject).toBe("New message from Maya P.");
  });

  it("never includes message bodies in new-message emails", () => {
    const r = renderEmail("new_message", { ...base, body: "SECRET BODY" })!;
    expect(r.html).not.toContain("SECRET BODY");
  });

  it("attaches a calendar invite to booking emails", () => {
    const r = renderEmail("session_booked", base)!;
    expect(r.attachments?.[0].name).toBe("lesson.ics");
    const ics = Buffer.from(r.attachments![0].content, "base64").toString();
    expect(ics).toContain("DTSTART:20261002T230000Z");
    expect(ics).toContain("BEGIN:VEVENT");
  });

  it("waitlist emails carry a removal link and say they're the only one", () => {
    const r = renderEmail("interest_match", { subject: "Trumpet", exact: true, leave_token: "a".repeat(32) })!;
    expect(r.html).toContain(`/waitlist/leave/${"a".repeat(32)}`);
    expect(r.text).toContain(`/waitlist/leave/${"a".repeat(32)}`);
    expect(r.html).toContain("only email");
  });

  it("contact alerts never include the message itself", () => {
    const r = renderEmail("contact_message", { topic: "concern", message: "secret details", message_id: "m-1" })!;
    expect(r.subject).toMatch(/URGENT/);
    expect(r.html).not.toContain("secret details");
    expect(r.html).toContain("/admin/inbox");
  });

  it("tells an admin who answered, without the answer", () => {
    const r = renderEmail("staff_reply", { sender_first: "Maya", audience: "tutor", staff_thread_id: "th-9", body: "secret text" })!;
    expect(r.subject).toBe("Maya (tutor) answered your message");
    expect(r.html).toContain("/admin/communications/th-9");
    expect(r.html).not.toContain("secret text");
    expect(renderEmail("staff_reply", { sender_first: "<b>x</b>" })!.html).not.toContain("<b>x</b>");
  });

  it("returns null for unknown templates so the worker can mark them failed", () => {
    expect(renderEmail("nope", base)).toBeNull();
  });
});

describe("every template the database queues has a renderer", () => {
  it("matches enqueue_email/notify_admins calls in the migrations", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "supabase/migrations");
    const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const queued = new Set<string>();
    for (const m of sql.matchAll(/(?:enqueue_email|notify_admins)\s*\(/g)) {
      // First snake_case literal after the call is the template name (payload keys come later).
      const lit = sql.slice(m.index! + m[0].length, m.index! + m[0].length + 300).match(/'([a-z]+(?:_[a-z]+)+)'/);
      if (lit && lit[1] !== "recipient_first") queued.add(lit[1]);
    }
    expect(queued.size).toBeGreaterThan(20);
    // Phone checks were retired (20261007000100_email_verified_consent.sql); queued copies were marked failed there.
    const retired = new Set(["consent_pending", "consent_verified", "consent_not_verified"]);
    const missing = [...queued].filter((t) => !retired.has(t) && renderEmail(t, {}) === null);
    expect(missing).toEqual([]);
  });
});

describe("teachership emails", () => {
  it("a moved lesson carries an updated calendar invite with the same event id", () => {
    const r = renderEmail("session_moved", { ...base, outcome: "moved", from: "Thu 5:00 PM", start_iso: "2026-10-03T21:00:00Z", end_iso: "2026-10-03T21:45:00Z" })!;
    expect(r.subject).toContain("moved");
    const ics = Buffer.from(r.attachments![0].content, "base64").toString();
    expect(ics).toContain("UID:00000000-0000-0000-0000-000000000001@teachforacause");
    expect(ics).toMatch(/SEQUENCE:\d+/);
  });

  const dates = [{ start_iso: "2026-10-03T21:00:00Z", end_iso: "2026-10-03T21:45:00Z", session_id: base.session_id }];
  it.each(["session_cancelled", "teachership_ended"])("%s attaches a file that takes the lesson off the calendar", (t) => {
    const r = renderEmail(t, { ...base, dates })!;
    const ics = Buffer.from(r.attachments![0].content, "base64").toString();
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("UID:00000000-0000-0000-0000-000000000001@teachforacause");
    expect(ics).toMatch(/SEQUENCE:\d+/);
    expect(r.html).toContain("Open the attached file to take it off");
    // A request that was never booked, and emails queued before dates were sent.
    for (const none of [[], null, undefined]) expect(renderEmail(t, { ...base, dates: none })!.attachments ?? []).toHaveLength(0);
  });

  it.each([
    ["session_cancelled", {}],
    ["session_cancelled", { count: 3 }],
    ["session_moved", { outcome: "moved", from: "Thu 5:00 PM" }],
    ["teachership_ended", {}],
  ])("%s sends a parent without a sign-in to a page they can open %o", (t, extra) => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    const r = renderEmail(t, { ...base, ...extra, guardian: true, dates })!;
    expect(r.html).not.toContain("/dashboard");
    expect(r.html).toMatch(t === "teachership_ended" ? /\/guardian"/ : /\/lesson\/[^"]+"/);
    vi.unstubAllEnvs();
  });

  it("tells a student's own parent who stopped the lessons", () => {
    const p = { ...base, role: "family", guardian: true, student_name: "Leo", other_name: "Maya R.", reason: "" };
    expect(renderEmail("teachership_ended", { ...p, by_student: true })!.text).toContain("Leo stopped lessons with Maya R.");
    expect(renderEmail("teachership_ended", { ...p, by_student: false })!.text).toContain("Maya R. stopped Leo's lessons.");
  });

  it("asking to move says the lesson stays at the old time, and attaches nothing", () => {
    const r = renderEmail("session_moved", { ...base, outcome: "requested", from: "Thu 5:00 PM", respond_by: "Wed 5:00 PM" })!;
    expect(r.html).toContain("stays booked at the old time");
    expect(r.attachments ?? []).toHaveLength(0);
  });

  it("an expired request tells the family to pick another time, and the tutor that nothing is needed", () => {
    expect(renderEmail("session_expired", { ...base, role: "family", waiting_on_you: false })!.html).toContain("try another tutor");
    expect(renderEmail("session_expired", { ...base, role: "tutor", waiting_on_you: true })!.html).toContain("We let the family know");
  });

  it("an instant booking tells the tutor it's already on their schedule", () => {
    expect(renderEmail("session_booked", { ...base, role: "tutor", instant: true })!.html).toContain("already on your schedule");
  });
});


describe("outreach email", () => {
  const p = { subject: "Hi {first_name}", body: `Hello {name},\n\nLine one\nline two ${evil}`, name: "Ada Lovelace", unsubscribe_token: "11111111-2222-3333-4444-555555555555" };
  it("fills names, escapes the admin's text and keeps paragraphs", () => {
    const r = renderEmail("form_outreach", p)!;
    expect(r.subject).toBe("Hi Ada");
    expect(r.html).toContain("Hello Ada Lovelace,");
    expect(r.html).toContain("Line one<br>line two");
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;");
  });
  it("always carries the unsubscribe link, in HTML and plain text", () => {
    const r = renderEmail("form_outreach", p)!;
    expect(r.html).toContain("/unsubscribe?t=11111111-2222-3333-4444-555555555555");
    expect(r.text).toContain("/unsubscribe?t=11111111-2222-3333-4444-555555555555");
    expect(r.html).not.toContain("/dashboard/profile");
  });
});

describe("outreach email looks like a normal email", () => {
  const TOKEN = crypto.randomUUID();
  const p = { subject: "Spring sign-ups", body: "Hi {first_name},\n\nDetails: https://example.org/info?a=1&b=2.\n\nThanks", name: "Ada", unsubscribe_token: TOKEN };
  it("has no banner heading and makes links clickable, safely", () => {
    const r = renderEmail("form_outreach", p)!;
    expect(r.html).not.toContain("<h1");
    expect(r.html).toContain('<a href="https://example.org/info?a=1&amp;b=2"');
    expect(r.html).toContain("b=2</a>.");
    const evilLink = renderEmail("form_outreach", { ...p, body: 'https://x.org/"><script>alert(1)</script>' })!;
    expect(evilLink.html).not.toContain("<script>");
  });
  it("carries one-click unsubscribe headers that point at the POST endpoint", () => {
    const r = renderEmail("form_outreach", p)!;
    expect(r.headers?.["List-Unsubscribe"]).toMatch(new RegExp(`^<https?://.+/api/unsubscribe\\?t=${TOKEN}>$`));
    expect(r.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
  it("a test copy says so and has no unsubscribe link", () => {
    const r = renderEmail("form_outreach", { subject: "Hello", body: "Body", name: "Test", test: true })!;
    expect(r.subject).toBe("[Test] Hello");
    expect(r.html).toContain("test copy sent only to you");
    expect(r.html).not.toContain("/unsubscribe");
    expect(r.headers).toBeUndefined();
  });
  it("uses EMAIL_REPLY_TO and OUTREACH_MAILING_ADDRESS when set", () => {
    process.env.EMAIL_REPLY_TO = "hello@example.org";
    process.env.OUTREACH_MAILING_ADDRESS = "123 Main St, Apex, NC";
    try {
      const r = renderEmail("form_outreach", p)!;
      expect(r.replyTo).toBe("hello@example.org");
      expect(r.html).toContain("123 Main St, Apex, NC");
      expect(r.text).toContain("123 Main St, Apex, NC");
    } finally {
      delete process.env.EMAIL_REPLY_TO;
      delete process.env.OUTREACH_MAILING_ADDRESS;
    }
  });
  it("never lets a subject carry a new line (header injection)", () => {
    expect(renderEmail("form_outreach", { ...p, subject: "Hi\r\nBcc: x@y.z" })!.subject).toBe("Hi Bcc: x@y.z");
  });

  it("a consent copy leaves the phone row out when the parent didn't give one", () => {
    expect(renderEmail("consent_receipt", base)!.text).toContain("919-555-0100");
    const r = renderEmail("consent_receipt", { ...base, guardian_phone: null })!;
    expect(r.text).not.toContain("Reachable at");
    expect(r.text).not.toContain("null");
  });

  it("tells an approved tutor to finish setup when families still can't see them", () => {
    expect(renderEmail("tutor_guardian_approved", { ...base, needs_setup: true })!.text).toContain("Google Meet link");
    expect(renderEmail("tutor_guardian_approved", base)!.text).not.toContain("finish your setup");
  });

  it("sign-in codes say what they are", () => {
    const r = renderEmail("verification_code", { code: "123456", purpose: "signin", recipient_first: "Pat" })!;
    expect(r.text).toContain("sign-in code");
    expect(r.text).toContain("123456");
  });
});

describe("reminders while a student waits for a parent", () => {
  const student = { recipient_first: "Leo", guardian_first: "Pat", guardian_email: "pat@example.test", resent: true, days_left: 13 };
  it("tells the student we sent it again and to ask their parent, with a way to resend or fix the address", () => {
    const e = renderEmail("student_consent_reminder", student)!;
    expect(e.subject).toBe("Reminder: ask Pat to approve your account");
    expect(e.text).toContain("sent the approval email to pat@example.test again");
    expect(e.text).toContain("13 days");
    expect(e.html).toContain("/dashboard");
  });
  it("doesn't claim a resend that didn't happen, and asks for an address when there is none", () => {
    const first = renderEmail("student_consent_reminder", { ...student, resent: false, days_left: 14 })!.text;
    expect(first).toContain("The approval email is in the inbox of pat@example.test");
    expect(first).not.toContain("again.");
    expect(first).toContain("14 days");
    const none = renderEmail("student_consent_reminder", { recipient_first: "Leo", guardian_first: null, guardian_email: null, resent: false, days_left: 1 })!;
    expect(none.subject).toBe("Reminder: add your parent’s email");
    expect(none.text).toContain("tomorrow");
  });
  it("tells the parent how long is left and how to stop the emails", () => {
    const e = renderEmail("guardian_invite", { recipient_first: "Pat", student_name: "Leo", token: "t", reminder: true, days_left: 3 })!;
    expect(e.text).toContain("3 days");
    expect(e.text).toContain("delete the request");
  });
});

describe("reminders while a tutor waits for a parent", () => {
  const tutor = { recipient_first: "Maya", guardian_first: "Pat", guardian_email: "pat@example.test", resent: true, reminders_left: 6 };
  it("tells the tutor we sent it again, and says so when it was the last one", () => {
    const e = renderEmail("tutor_guardian_reminder", tutor)!;
    expect(e.subject).toBe("Reminder: ask Pat to approve you as a tutor");
    expect(e.text).toContain("pat@example.test again");
    expect(e.html).toContain("/dashboard");
    expect(e.text).not.toContain("last reminder");
    expect(renderEmail("tutor_guardian_reminder", { ...tutor, reminders_left: 0 })!.text).toContain("last reminder");
    expect(renderEmail("tutor_guardian_reminder", { ...tutor, resent: false })!.text).toContain("The approval email is in the inbox of pat@example.test");
  });
  it("tells the parent the reminders end, but not when the tutor resent it themselves", () => {
    const parent = { recipient_first: "Pat", tutor_name: "Maya Rodriguez", tutor_first: "Maya", token: "t", reminder: true };
    expect(renderEmail("tutor_guardian_request", { ...parent, reminders_left: 6 })!.text).toContain("then stop");
    expect(renderEmail("tutor_guardian_request", { ...parent, reminders_left: 0 })!.text).toContain("last reminder");
    expect(renderEmail("tutor_guardian_request", parent)!.text).not.toContain("remind you every");
  });
});
