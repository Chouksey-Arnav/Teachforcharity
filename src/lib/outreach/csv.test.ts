import { describe, expect, it } from "vitest";
import { parseDelimited, parseFormResponses, personalize } from "./csv";

describe("parseDelimited", () => {
  it("handles quotes, doubled quotes and newlines inside a cell", () => {
    expect(parseDelimited('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
    ]);
  });
  it("reads tab-separated text copied from a sheet", () => {
    expect(parseDelimited("Name\tEmail\nAda\tada@x.org")).toEqual([
      ["Name", "Email"],
      ["Ada", "ada@x.org"],
    ]);
  });
  it("reads pasted tab-separated text even when the questions contain commas", () => {
    expect(parseDelimited("Name, first, last, middle\tEmail, please\nAda\tada@x.org")).toEqual([
      ["Name, first, last, middle", "Email, please"],
      ["Ada", "ada@x.org"],
    ]);
  });
  it("drops blank lines and a byte-order mark", () => {
    expect(parseDelimited("﻿a\n\n,\nb\r\n")).toEqual([["a"], ["b"]]);
  });
});

describe("parseFormResponses", () => {
  const csv = [
    "Timestamp,Email Address,Full name,Grade,Which instrument?",
    "12/14/2026 9:05:00,Ada@Example.org,Ada Lovelace,7,Violin",
    "12/14/2026 10:00:00,not-an-email,Nobody,6,",
    "12/15/2026 8:00:00,ada@example.org,,8,Cello",
    "12/15/2026 8:30:00,ben@example.org,Ben,6,Piano",
  ].join("\n");

  it("finds Google's email and name columns and keeps the other answers", () => {
    const r = parseFormResponses(csv, "Spring sign-up");
    expect(r.emailColumn).toBe("Email Address");
    expect(r.nameColumns).toEqual(["Full name"]);
    expect(r.skipped).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.rows).toHaveLength(2);
    const ada = r.rows.find((x) => x.email === "ada@example.org")!;
    expect(ada.name).toBe("Ada Lovelace"); // a blank later name doesn't erase it
    expect(ada.form).toBe("Spring sign-up");
    expect(ada.answers).toEqual({ Grade: "8", "Which instrument?": "Cello" });
    expect(ada.submitted_at).toMatch(/^2026-12-15T/);
  });

  it("prefers a parent's email and joins first and last names", () => {
    const r = parseFormResponses("First name,Last name,Student email,Parent email\nMia,Ruiz,mia@kid.org,mom@home.org");
    expect(r.emailColumn).toBe("Parent email");
    expect(r.rows[0]).toMatchObject({ email: "mom@home.org", name: "Mia Ruiz", answers: { "Student email": "mia@kid.org" } });
  });

  it("falls back to the column that holds emails", () => {
    const r = parseFormResponses("Who,Where\nZed,zed@x.org");
    expect(r.emailColumn).toBe("Where");
    expect(r.rows[0].email).toBe("zed@x.org");
  });

  it("returns nothing useful without an email column", () => {
    const r = parseFormResponses("Name,Grade\nAda,7");
    expect(r.rows).toEqual([]);
    expect(r.emailColumn).toBeNull();
  });
});

describe("answer limits", () => {
  it("keeps a contact's answers under the database limit", () => {
    const qs = Array.from({ length: 60 }, (_, i) => `Question ${i} ${"q".repeat(200)}`);
    const csv = ["Email," + qs.join(","), "a@x.org," + qs.map(() => "é".repeat(900)).join(",")].join("\n");
    const r = parseFormResponses(csv);
    const n = Object.keys(r.rows[0].answers).length;
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThanOrEqual(30);
    expect(Buffer.byteLength(JSON.stringify(r.rows[0].answers))).toBeLessThan(16384);
  });
});

describe("answer count", () => {
  it("keeps at most 30 short answers", () => {
    const qs = Array.from({ length: 50 }, (_, i) => `Q${i}`);
    const r = parseFormResponses(["Email," + qs.join(","), "a@x.org," + qs.map(() => "yes").join(",")].join("\n"));
    expect(Object.keys(r.rows[0].answers)).toHaveLength(30);
  });
});

describe("personalize", () => {
  it("fills names and falls back to 'there'", () => {
    expect(personalize("Hi {first_name}, welcome {name}!", "Ada Lovelace")).toBe("Hi Ada, welcome Ada Lovelace!");
    expect(personalize("Hi {first_name}", null)).toBe("Hi there");
    expect(personalize("Hi { FIRST_NAME }", "Ben")).toBe("Hi Ben");
  });
});
