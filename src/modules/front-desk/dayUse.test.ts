import { describe, it, expect } from "vitest";
import { dayUseHours, minutesLabel, minutesBetween } from "@/modules/front-desk/data/dayUse";

/* A day use's hours on the stay panel and the Rooms bar (the owner's D7-1, 301). */
describe("a day use's hours", () => {
  it("counts the minutes across the times, past midnight too", () => {
    expect(minutesBetween("2026-08-27T05:35:00Z", "2026-08-27T11:15:00Z")).toBe(340);
    expect(minutesBetween("2026-08-27T18:00:00Z", "2026-08-28T01:30:00Z")).toBe(450);
    expect(minutesLabel(340)).toBe("5 h 40 min");
    expect(minutesLabel(45)).toBe("45 min");
    expect(minutesLabel(360)).toBe("6 h");
  });

  it("says booked and stayed, in since while in house, and a dash when no hours were booked", () => {
    const tz = "Asia/Kolkata";
    /* 11:05 to 16:45 in Pune is 05:35 to 11:15 UTC. */
    expect(dayUseHours({ from: "11:00", to: "17:00", inAt: "2026-08-27T05:35:00Z", outAt: "2026-08-27T11:15:00Z" }, tz))
      .toBe("Booked 11:00–17:00 · stayed 5 h 40 min");
    expect(dayUseHours({ from: "11:00", to: "17:00", inAt: "2026-08-27T05:35:00Z", outAt: null }, tz))
      .toBe("Booked 11:00–17:00 · in since 11:05");
    expect(dayUseHours({ from: "11:00", to: "17:00", inAt: null, outAt: null }, tz)).toBe("Booked 11:00–17:00");
    expect(dayUseHours({ from: null, to: null, inAt: null, outAt: null }, tz)).toBe("Booked -");
  });
});
