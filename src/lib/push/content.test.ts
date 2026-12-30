import { describe, expect, it } from "vitest";
import { pushContent } from "./content";

const sid = "0b0c9f5e-1d2a-4b8e-9c3a-6f5e4d3c2b1a";

describe("pushContent", () => {
  it("never puts message text or a Meet link on the lock screen", () => {
    const c = pushContent("new_message", { sender_name: "Maya R.", student_name: "Leo", thread_id: sid, body: "secret text", meet_url: "https://meet.google.com/x" })!;
    expect(c.title).toBe("New message from Maya R.");
    expect(JSON.stringify(c)).not.toMatch(/secret text|meet\.google/);
    expect(c.url).toBe(`/dashboard/messages/${sid}`);
  });

  it("only links inside the site, even with a hostile payload", () => {
    const c = pushContent("new_message", { sender_name: "x", thread_id: "../../evil.com" })!;
    expect(c.url).toBe("/dashboard/messages");
    const r = pushContent("session_reminder", { subject: "Flute", when: "Mon", session_id: "https://evil.com" })!;
    expect(r.url.startsWith("/dashboard/lessons")).toBe(true);
  });

  it("a program message opens its conversation without its text, and never buzzes a child about their parent's", () => {
    const c = pushContent("staff_message", { staff_thread_id: sid, body: "secret text" })!;
    expect(c.url).toBe(`/dashboard/messages/staff/${sid}`);
    expect(JSON.stringify(c)).not.toContain("secret text");
    expect(pushContent("staff_message", { guardian: true, direct: true, body: "secret text" })).toBeNull();
  });

  it("one notification per message bundle", () => {
    const c = pushContent("new_message", { sender_name: "Maya R.", total: 4, threads: [{}], thread_id: sid })!;
    expect(c.title).toBe("4 new messages from Maya R.");
    expect(c.tag).toBe("messages");
    const many = pushContent("new_message", { sender_name: "Maya R.", total: 5, threads: [{}, {}] })!;
    expect(many.title).toBe("5 new messages");
    expect(many.url).toBe("/dashboard/updates");
    expect(pushContent("new_message", { sender_name: "Maya R.", urgent: true, thread_id: sid })!.title).toBe("Maya R.: message about your lesson");
    expect(pushContent("new_message", { sender_name: "Maya R.", booking: true, urgent: false, thread_id: sid })!.title).toBe("Maya R.: message about booking");
  });

  it("describes weekly series once", () => {
    const c = pushContent("session_requested", { subject: "Clarinet", student_name: "Leo", weeks: 4, weekly: "Thursdays at 5:00 PM ET", when: "Thu" })!;
    expect(c.title).toBe("Weekly Clarinet lessons requested");
    expect(c.body).toContain("Thursdays at 5:00 PM ET");
  });

  it("covers the request and proposal steps, and never buzzes for a parent's copy", () => {
    const ask = pushContent("tutor_request", { tutor_name: "Maya R.", student_name: "Leo", self: true, subject: "Clarinet", request_id: sid, note: "hi there" })!;
    expect(ask.title).toBe("Maya R. wants to teach you");
    expect(JSON.stringify(ask)).not.toContain("hi there");
    expect(pushContent("tutor_request", { tutor_name: "Maya R.", guardian: true })).toBeNull();
    expect(pushContent("match_made", { role: "tutor", student_name: "Leo", subject: "Clarinet", thread_id: sid })!.url).toBe(`/dashboard/messages/${sid}`);
    expect(pushContent("match_made", { role: "guardian" })).toBeNull();
    expect(pushContent("session_proposed", { subject: "Clarinet", tutor_name: "Maya R.", when: "Thu" })!).toMatchObject({ title: "Clarinet lesson proposed", body: "Maya R. · Thu. Tap to confirm or decline." });
    expect(ask.url).toBe(`/dashboard/requests/${sid}`);
  });

  it("opens the exact lesson, never a list to search", () => {
    for (const t of ["session_proposed", "session_requested", "session_countered", "session_booked", "session_moved", "session_declined", "session_cancelled", "session_reminder", "session_confirm_request", "log_reminder"])
      expect(pushContent(t, { session_id: sid })!.url, t).toBe(`/dashboard/lessons/${sid}`);
  });

  it("opens the tutor's times to book the next lesson, and stays quiet for the parent's copy", () => {
    const p = { tutor_id: sid, student_id: sid, subject_id: sid, student_name: "Leo", other_name: "Maya R.", self: true };
    expect(pushContent("rebook_reminder", p)).toMatchObject({ title: "Time for your next lesson", url: `/dashboard/tutors/${sid}?student=${sid}&subject=${sid}#book` });
    expect(pushContent("rebook_reminder", { ...p, tutor_id: "//evil.com" })!.url).toBe("/dashboard/book");
    expect(pushContent("rebook_reminder", { ...p, guardian: true })).toBeNull();
  });

  it("skips emails that aren't for the device's owner, and non-urgent ones", () => {
    expect(pushContent("session_booked", { role: "guardian", subject: "Flute" })).toBeNull();
    expect(pushContent("weekly_digest", {})).toBeNull();
    expect(pushContent("verification_code", { code: "123456" })).toBeNull();
    expect(pushContent("new_sign_in", {})).toBeNull();
  });

  it("caps long names", () => {
    const c = pushContent("new_message", { sender_name: "A".repeat(500) })!;
    expect(c.title.length).toBeLessThan(120);
  });
});
