import { describe, expect, it } from "vitest";
import { sameMailbox } from "./mailbox";

describe("sameMailbox", () => {
  it.each([
    ["leo@example.test", "LEO@example.test "],
    ["leo.kim@gmail.com", "leokim@gmail.com"],
    ["leokim+mom@gmail.com", "leo.kim@googlemail.com"],
    ["leo+mom@example.test", "leo@example.test"],
  ])("%s and %s reach the same person", (a, b) => expect(sameMailbox(a, b)).toBe(true));
  it.each([
    ["leo@example.test", "mom@example.test"],
    ["leo.kim@example.test", "leokim@example.test"],
    ["leo@gmail.com", "leo@example.test"],
  ])("%s and %s don't", (a, b) => expect(sameMailbox(a, b)).toBe(false));
});
