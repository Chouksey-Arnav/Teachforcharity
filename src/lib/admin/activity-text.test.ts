import { describe, expect, it } from "vitest";
import { describeAction, describeDetails, describeTemplate } from "./activity-text";

describe("activity log wording", () => {
  it("names known actions in plain English", () => {
    expect(describeAction("admin.login")).toBe("Admin signed in");
    expect(describeAction("admin.password_failed")).toBe("Wrong admin password entered");
    expect(describeAction("outreach.send")).toBe("Email sent to form sign-ups");
    expect(describeAction("email.backup_used")).toBe("Main email sender failed, so the backup sent it");
    expect(describeAction("email.code_failed")).toBe("Sign-in code email failed to send");
  });

  it("tidies an action it doesn't know", () => {
    expect(describeAction("widget.got_moved")).toBe("Widget got moved");
    expect(describeAction("plain_thing")).toBe("plain thing");
  });

  it("turns event details into readable pairs, hiding ids and raw JSON", () => {
    const text = describeDetails({
      recipients: 12,
      audience: "all",
      ids: ["x"],
      profile: "0b5f8c9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      flags: { high: true },
      empty: "",
    });
    expect(text).toBe("people: 12 · sent to: all · flags: high yes");
    expect(text).not.toContain("{");
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("summarises long lists and caps the number of pairs", () => {
    expect(describeDetails({ to: ["a@x.org", "b@x.org", "c@x.org", "d@x.org", "e@x.org"] })).toBe("to: a@x.org, b@x.org, c@x.org and 2 more");
    expect(describeDetails({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }).split(" · ")).toHaveLength(5);
    expect(describeDetails(null)).toBe("");
  });

  it("names email templates", () => {
    expect(describeTemplate("form_outreach")).toBe("Email to form sign-ups");
    expect(describeTemplate("verification_code")).toBe("Verification code");
    expect(describeTemplate("something_new")).toBe("something new");
  });
});
