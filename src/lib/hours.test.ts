import { describe, expect, it } from "vitest";
import { formatHours, verifierLabel } from "./hours";

describe("formatHours", () => {
  it("shows a 45-minute lesson as 0.75 everywhere", () => {
    expect([0, 30, 45, 60, 75, 90, 600, 6000].map(formatHours)).toEqual(["0", "0.5", "0.75", "1", "1.25", "1.5", "10", "100"]);
  });
});

describe("verifierLabel", () => {
  it("never names a person or partner for hours nobody reviewed", () => {
    expect(verifierLabel("Automatic")).toBe("the program, automatically");
    expect(verifierLabel("Program admin")).toBe("the program administrator");
    expect(verifierLabel("DOCNC")).toBe("DOCNC");
  });
});
