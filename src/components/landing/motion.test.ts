import { describe, expect, it } from "vitest";
import { overshoot, part, progress } from "./motion";

describe("part", () => {
  it("is 0 before its stretch, 1 after it, and halfway in the middle", () => {
    expect(part(0.1, 0.2, 0.6)).toBe(0);
    expect(part(0.9, 0.2, 0.6)).toBe(1);
    expect(part(0.4, 0.2, 0.6)).toBeCloseTo(0.5);
  });
});

describe("overshoot", () => {
  it("starts shut, passes fully open, and settles exactly open", () => {
    expect(overshoot(-1)).toBeCloseTo(0);
    expect(overshoot(0)).toBeCloseTo(0);
    expect(Math.max(...[0.6, 0.7, 0.8].map(overshoot))).toBeGreaterThan(1);
    expect(overshoot(1)).toBe(1);
    expect(overshoot(2)).toBe(1);
  });
});

describe("progress", () => {
  it("runs a pinned section from its top to its last screen, and never leaves 0 to 1", () => {
    expect(progress({ top: 300, height: 2000 }, 1000, false)).toBe(0);
    expect(progress({ top: -500, height: 2000 }, 1000, false)).toBe(0.5);
    expect(progress({ top: -4000, height: 2000 }, 1000, false)).toBe(1);
  });
  it("runs an entering section as it crosses the screen", () => {
    expect(progress({ top: 1000, height: 300 }, 1000, true)).toBe(0);
    expect(progress({ top: 250, height: 300 }, 1000, true)).toBe(0.75);
  });
  it("copes with a section exactly one screen tall", () => {
    expect(progress({ top: 0, height: 1000 }, 1000, false)).toBeCloseTo(0);
  });
});
