import { describe, expect, it } from "vitest";
import { computeNextRun, computeUpcomingRuns } from "../src/scheduler/cronParser.js";

describe("cronParser", () => {
  it("computes next run for a valid cron in timezone", () => {
    const now = new Date("2025-01-01T00:00:00.000Z");
    const next = computeNextRun("*/5 * * * *", "UTC", now);

    expect(next.toISOString()).toBe("2025-01-01T00:05:00.000Z");
  });

  it("throws for invalid cron", () => {
    expect(() => computeNextRun("invalid", "UTC", new Date())).toThrow();
  });

  it("previews consecutive occurrences using the scheduler's local time across daylight saving", () => {
    const now = new Date("2025-03-08T00:00:00.000Z");
    const times = computeUpcomingRuns("0 9 * * *", "America/New_York", 3, now);
    expect(times[0]).toEqual(computeNextRun("0 9 * * *", "America/New_York", now));
    expect(times.map((time) => time.toISOString())).toEqual([
      "2025-03-08T14:00:00.000Z",
      "2025-03-09T13:00:00.000Z",
      "2025-03-10T13:00:00.000Z"
    ]);
  });
});
