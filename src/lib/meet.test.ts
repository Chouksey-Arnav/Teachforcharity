import { describe, expect, it } from "vitest";
import { findMeetUrl, meetProblem, normalizeMeetUrl } from "./meet";

describe("normalizeMeetUrl", () => {
  it.each([
    ["https://meet.google.com/abc-defg-hij", "https://meet.google.com/abc-defg-hij"],
    ["meet.google.com/abc-defg-hij", "https://meet.google.com/abc-defg-hij"],
    ["  HTTPS://MEET.GOOGLE.COM/ABC-DEFG-HIJ?authuser=0  ", "https://meet.google.com/abc-defg-hij"],
    ["abc-defg-hij", "https://meet.google.com/abc-defg-hij"],
    ["http://meet.google.com/abc-defg-hij/", "https://meet.google.com/abc-defg-hij"],
  ])("accepts %s", (input, out) => expect(normalizeMeetUrl(input)).toBe(out));

  it.each(["", "https://zoom.us/j/123", "https://meet.google.com/", "https://meet.google.com.evil.test/abc-defg-hij",
    "https://evil.test/meet.google.com/abc-defg-hij", "abc-defg", "javascript:alert(1)"])("rejects %s", (input) =>
    expect(normalizeMeetUrl(input)).toBeNull(),
  );
});

describe("findMeetUrl", () => {
  it.each([
    "To join the video meeting, click this link: https://meet.google.com/abc-defg-hij",
    "Maya's lesson\nhttps://meet.google.com/abc-defg-hij.\nOr dial +1 555-555-0100",
    "(meet.google.com/abc-defg-hij)",
    "abc-defg-hij",
  ])("finds the link in %j", (text) => expect(findMeetUrl(text)).toBe("https://meet.google.com/abc-defg-hij"));
  it.each(["", "see you at our-next-gig ok", "https://meet.google.com.evil.test/abc-defg-hij", "https://evil.test/meet.google.com/abc-defg-hij", "https://meet.google.com/new"])("finds nothing in %j", (text) =>
    expect(findMeetUrl(text)).toBeNull());
  it("says what to do instead", () => {
    expect(meetProblem("")).toBeNull();
    expect(meetProblem("meet.google.com/abc-defg-hij")).toBeNull();
    expect(meetProblem("https://us05web.zoom.us/j/1")).toMatch(/only happen on Google Meet/);
    expect(meetProblem("https://meet.google.com/landing")).toMatch(/home page/);
    expect(meetProblem("hello")).toMatch(/doesn’t look like/);
  });
});
