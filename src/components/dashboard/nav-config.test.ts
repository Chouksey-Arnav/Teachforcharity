import { describe, expect, it } from "vitest";
import { allItems, navFor } from "./nav-config";

const counts = { action: 0, unread: 0 };
const tabs = (...a: Parameters<typeof navFor>) => allItems(navFor(...a)).filter((i) => i.tab).map((i) => i.href);

describe("menu", () => {
  it("gives families and tutors the same four phone tabs, booking included", () => {
    const want = ["/dashboard", "/dashboard/book", "/dashboard/lessons", "/dashboard/messages"];
    for (const matching of [false, true]) {
      expect(tabs("family", counts, "student", matching)).toEqual(want);
      expect(tabs("family", counts, "parent", matching)).toEqual(want);
      expect(tabs("tutor", counts, null, matching)).toEqual(want);
    }
  });
  it("still lists every page, once", () => {
    const all = allItems(navFor("tutor", counts, null, false, true)).map((i) => i.href);
    expect(new Set(all).size).toBe(all.length);
    for (const p of ["/dashboard/my-students", "/dashboard/hours", "/dashboard/updates", "/dashboard/find-students", "/dashboard/report"]) expect(all).toContain(p);
    expect(allItems(navFor("reviewer", counts)).map((i) => i.href)).not.toContain("/dashboard/book");
  });
});
