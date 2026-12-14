import { describe, expect, it } from "vitest";
import { adminEmails, adminSessionState, isAdminEmail } from "./state";

describe("adminSessionState", () => {
  it("opens the console for an admin, with or without two-factor", () => {
    expect(adminSessionState({ role: "admin" })).toBe("ok");
  });
  it("refuses every other role", () => {
    for (const role of ["family", "tutor", "reviewer", "none"]) expect(adminSessionState({ role })).toBe("not_admin");
  });
  it("treats no profile as signed out", () => {
    expect(adminSessionState({ role: null })).toBe("signed_out");
  });
});

describe("admin email", () => {
  it("defaults to the program's admin account", () => {
    expect(adminEmails(undefined)).toEqual(["smartcrickai@gmail.com"]);
    expect(adminEmails("  ")).toEqual(["smartcrickai@gmail.com"]);
  });
  it("matches regardless of case and spacing", () => {
    expect(isAdminEmail(" SmartCrickAI@Gmail.com ", undefined)).toBe(true);
  });
  it("refuses anything else, including look-alikes", () => {
    for (const e of ["", "smartcrickai@gmail.co", "smart.crickai@gmail.com", "smartcrickai+x@gmail.com", "someone@example.org", null]) {
      expect(isAdminEmail(e, undefined)).toBe(false);
    }
  });
  it("can be overridden with a comma-separated list", () => {
    expect(isAdminEmail("a@x.org", "a@x.org, B@y.org")).toBe(true);
    expect(isAdminEmail("b@y.org", "a@x.org, B@y.org")).toBe(true);
    expect(isAdminEmail("smartcrickai@gmail.com", "a@x.org")).toBe(false);
  });
});
