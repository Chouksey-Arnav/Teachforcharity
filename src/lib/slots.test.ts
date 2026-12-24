import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { bestSlot, bookAgainSlot, dayPart, defaultMinutes, keepSlot, openSlots, quickPicks, weeklyStarts, type OpenSlot } from "./slots";
import { easternParts, easternToUtc, validateSlot } from "./time";

// Monday, October 5, 2026, 9:00 AM Eastern.
const now = easternToUtc("2026-10-05", "09:00")!;

describe("openSlots", () => {
  it("offers half-hour starts inside the tutor's blocks, with the tutor's notice", () => {
    // A tutor the student already has, who asks for 2 hours' notice.
    const slots = openSlots({ tutorAvailability: ["mon_afternoon"], studentAvailability: [], busy: [], minutes: 45, now, days: 1, leadHours: 2 });
    // After school is 3–5 PM: 3:00, 3:30, 4:00 fit a 45-minute lesson; 4:30 would end after 5.
    expect(slots.map((s) => s.time)).toEqual(["15:00", "15:30", "16:00"]);
    expect(slots.every((s) => s.date === "2026-10-05")).toBe(true);
  });

  it("gives a new tutor 12 hours to answer by default", () => {
    const slots = openSlots({ tutorAvailability: ["mon_afternoon", "tue_afternoon"], studentAvailability: [], busy: [], minutes: 45, now, days: 2 });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => Date.parse(s.start) >= now.getTime() + 12 * 3600_000)).toBe(true);
    expect(slots.some((s) => s.date === "2026-10-05")).toBe(false);
  });

  it("skips times that overlap busy lessons and flags times the student is also free", () => {
    const busy = [{ start: easternToUtc("2026-10-06", "17:30")!.toISOString(), end: easternToUtc("2026-10-06", "18:15")!.toISOString() }];
    const slots = openSlots({ tutorAvailability: ["tue_early_evening"], studentAvailability: ["tue_early_evening"], busy, minutes: 30, now, days: 2 });
    expect(slots.map((s) => s.time)).toEqual(["17:00", "18:30"]);
    expect(slots.every((s) => s.both)).toBe(true);
  });

  it("never offers something the program rules reject (property)", () => {
    const blocks = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].flatMap((d) => ["morning", "midday", "afternoon", "early_evening", "evening"].map((b) => `${d}_${b}`));
    fc.assert(
      fc.property(
        fc.subarray(blocks, { minLength: 1 }),
        fc.constantFrom(30, 45, 60),
        fc.integer({ min: 0, max: 400 * 24 * 60 }),
        (tutor, minutes, offsetMin) => {
          const at = new Date(now.getTime() + offsetMin * 60000);
          for (const s of openSlots({ tutorAvailability: tutor, studentAvailability: [], busy: [], minutes, now: at, days: 8 })) {
            const start = new Date(s.start);
            const p = easternParts(start);
            const end = easternParts(new Date(start.getTime() + minutes * 60000));
            if (start.getTime() < at.getTime() + 2 * 3600_000) return false;
            if (p.minutes % 30 !== 0 || p.minutes < 8 * 60 || end.minutes > 22 * 60 || end.date !== p.date) return false;
            if (p.date !== s.date || p.time !== s.time) return false;
            if (validateSlot(start, minutes, at) !== null) return false;
          }
          return true;
        },
      ),
      { numRuns: 150 },
    );
    // ~150 runs × a week of slots, each re-checked through Intl: slow under a loaded parallel run.
  }, 30_000);
});

describe("weeklyStarts", () => {
  it("keeps 5 PM Eastern across the end of daylight saving time", () => {
    const starts = weeklyStarts("2026-10-22", "17:00", 3);
    expect(starts.map((d) => easternParts(d).time)).toEqual(["17:00", "17:00", "17:00"]);
    expect(starts.map((d) => easternParts(d).date)).toEqual(["2026-10-22", "2026-10-29", "2026-11-05"]);
    // The UTC hour changes when DST ends (Nov 1).
    expect(starts[1].getUTCHours()).toBe(21);
    expect(starts[2].getUTCHours()).toBe(22);
  });
});

describe("slot helpers", () => {
  const slot = (time: string, both: boolean) => ({ start: `2026-10-05T${time}:00Z`, date: "2026-10-05", time, both });

  it("suggests the earliest time that fits the student, falling back to the earliest", () => {
    expect(bestSlot([slot("15:00", false), slot("17:00", true), slot("18:00", true)])?.time).toBe("17:00");
    expect(bestSlot([slot("15:00", false), slot("16:00", false)])?.time).toBe("15:00");
    expect(bestSlot([])).toBeNull();
  });

  it("names the part of the day at the noon and 5 PM boundaries", () => {
    expect(["08:00", "11:45", "12:00", "16:45", "17:00", "21:30"].map(dayPart)).toEqual([
      "Morning", "Morning", "Afternoon", "Afternoon", "Evening", "Evening",
    ]);
  });

  it("uses the student's preferred length only when the tutor offers it", () => {
    expect(defaultMinutes([30, 45, 60], 60)).toBe(60);
    expect(defaultMinutes([30, 45], 60)).toBe(30);
    expect(defaultMinutes([45], undefined)).toBe(45);
    expect(defaultMinutes([], 30)).toBe(45);
  });
});

describe("calendar labels", () => {
  it("labels today and tomorrow in Eastern time, then the date", async () => {
    const { friendlyDay, weekdayIndex } = await import("./slots");
    // 11:30 PM Eastern on Monday Oct 5 is already Tuesday in UTC.
    const late = easternToUtc("2026-10-05", "23:30")!;
    expect(friendlyDay("2026-10-05", late)).toBe("Today");
    expect(friendlyDay("2026-10-06", late)).toBe("Tomorrow");
    expect(friendlyDay("2026-10-08", late)).toBe("Thu, Oct 8");
    expect(weekdayIndex("2026-10-05")).toBe(0);
    expect(weekdayIndex("2026-10-11")).toBe(6);
  });
});

describe("bookAgainSlot", () => {
  const slots = openSlots({ tutorAvailability: ["thu_evening", "fri_evening"], studentAvailability: [], busy: [], minutes: 45, now, days: 21, leadHours: 2 });
  const lastThu = easternToUtc("2026-10-01", "19:00")!.toISOString();

  it("suggests the same weekday and time, after anything already booked", () => {
    expect(bookAgainSlot(lastThu, slots)).toMatchObject({ date: "2026-10-08", time: "19:00" });
    expect(bookAgainSlot(lastThu, slots, easternToUtc("2026-10-08", "19:00")!.toISOString())).toMatchObject({ date: "2026-10-15", time: "19:00" });
  });

  it("suggests nothing when that time isn't open", () => {
    expect(bookAgainSlot(easternToUtc("2026-10-01", "19:15")!.toISOString(), slots)).toBeNull();
    expect(bookAgainSlot(easternToUtc("2026-09-29", "19:00")!.toISOString(), slots)).toBeNull(); // a Tuesday
  });
});

describe("quickPicks", () => {
  const slot = (date: string, time: string, both = false): OpenSlot => ({ date, time, both, start: easternToUtc(date, time)!.toISOString() });

  it("suggests one time on each of the soonest days, preferring times the student is free", () => {
    const slots = [slot("2026-10-06", "15:00"), slot("2026-10-06", "17:00", true), slot("2026-10-07", "15:00"), slot("2026-10-08", "16:00", true), slot("2026-10-09", "16:00", true), slot("2026-10-10", "16:00", true)];
    expect(quickPicks(slots).map((s) => `${s.date} ${s.time}`)).toEqual(["2026-10-06 17:00", "2026-10-08 16:00", "2026-10-09 16:00"]);
  });
  it("fills up with other days when few fit, in date order", () => {
    const slots = [slot("2026-10-06", "15:00"), slot("2026-10-07", "15:00"), slot("2026-10-09", "16:00", true)];
    expect(quickPicks(slots).map((s) => s.date)).toEqual(["2026-10-06", "2026-10-07", "2026-10-09"]);
  });
  it("leaves the calendar alone when there's hardly anything to choose from", () => {
    expect(quickPicks([])).toEqual([]);
    expect(quickPicks([slot("2026-10-06", "15:00"), slot("2026-10-06", "15:30")])).toEqual([]);
  });
  it("only ever suggests open times, on different days, soonest first (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ d: fc.integer({ min: 6, max: 20 }), h: fc.integer({ min: 9, max: 20 }), both: fc.boolean() }), { maxLength: 40 }), (raw) => {
        const slots = raw.map((r) => slot(`2026-10-${String(r.d).padStart(2, "0")}`, `${String(r.h).padStart(2, "0")}:00`, r.both)).sort((a, b) => a.start.localeCompare(b.start));
        const picks = quickPicks(slots);
        expect(picks.length).toBeLessThanOrEqual(3);
        expect(picks.every((p) => slots.includes(p))).toBe(true);
        expect(new Set(picks.map((p) => p.date)).size).toBe(picks.length);
        expect(picks.map((p) => p.start)).toEqual(picks.map((p) => p.start).sort());
      }),
    );
  });
});

describe("keepSlot", () => {
  it("keeps the chosen time when the new length still fits, and drops it when it doesn't", () => {
    const opts = { tutorAvailability: ["tue_afternoon"], studentAvailability: [], busy: [], now, days: 2 };
    const half = openSlots({ ...opts, minutes: 30 });
    const hour = openSlots({ ...opts, minutes: 60 });
    expect(keepSlot(half.find((s) => s.time === "15:00")!, hour)?.time).toBe("15:00");
    expect(keepSlot(half.find((s) => s.time === "16:30")!, hour)).toBeNull();
    expect(keepSlot(null, hour)).toBeNull();
  });
});
