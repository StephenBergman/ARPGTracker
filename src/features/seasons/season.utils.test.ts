import { afterEach, describe, expect, it, vi } from "vitest";
import { formatAnnouncedStart, formatCalendarDate, formatCalendarDateTime, formatRelativeDuration, getSeasonProgress, getTimeSince, getTimeUntil } from "./season.utils";

afterEach(() => vi.unstubAllEnvs());

describe("season date utilities", () => {
  const now = Date.parse("2026-03-08T06:30:00Z");

  it("splits future durations without going negative", () => {
    expect(getTimeUntil("2026-03-09T08:32:03Z", now)).toEqual({ totalMilliseconds: 93_723_000, days: 1, hours: 2, minutes: 2, seconds: 3 });
    expect(getTimeUntil("2026-03-08T06:29:00Z", now).totalMilliseconds).toBe(0);
  });

  it("handles missing and malformed values safely", () => {
    expect(getTimeUntil(undefined, now).totalMilliseconds).toBe(0);
    expect(getTimeSince("invalid", now).days).toBe(0);
    expect(formatCalendarDate("invalid")).toBeNull();
  });

  it("uses absolute UTC instants across a DST boundary", () => {
    expect(getTimeUntil("2026-03-08T08:30:00Z", now).hours).toBe(2);
  });

  it("clamps progress and rejects unusable ranges", () => {
    expect(getSeasonProgress("2026-01-01T00:00:00Z", "2026-01-11T00:00:00Z", Date.parse("2026-01-06T00:00:00Z"))).toBe(0.5);
    expect(getSeasonProgress("2026-01-11T00:00:00Z", "2026-01-01T00:00:00Z", now)).toBeNull();
  });

  it("formats the largest meaningful duration unit", () => {
    expect(formatRelativeDuration(getTimeUntil("2026-03-09T08:32:03Z", now))).toBe("1 day");
  });

  it.each([
    ["America/New_York", /12:30.*PM.*EST/, /12:30.*PM.*EDT/],
    ["America/Los_Angeles", /9:30.*AM.*PST/, /9:30.*AM.*PDT/],
    ["Europe/Paris", /6:30.*PM/, /6:30.*PM/],
  ])("displays UTC launch instants in the user's timezone %s", (zone, winter, summer) => {
    vi.stubEnv("TZ", zone);
    expect(formatCalendarDateTime("2026-12-01T17:30:00Z", "en-US")).toMatch(winter);
    expect(formatCalendarDateTime("2026-07-15T16:30:00Z", "en-US")).toMatch(summer);
    expect(formatCalendarDateTime("invalid")).toBeNull();
  });

  it("preserves a day-only Pacific announcement rather than converting a fabricated midnight", () => {
    vi.stubEnv("TZ", "Pacific/Auckland");
    expect(formatAnnouncedStart({ date: "2026-12-11", timeZone: "America/Los_Angeles" }, "en-US")).toBe("December 11, 2026 (Pacific Time)");
    expect(formatAnnouncedStart({ date: "2026-02-30", timeZone: "America/Los_Angeles" })).toBeNull();
    expect(formatAnnouncedStart({ date: "2026-12-11", timeZone: "invalid" })).toBeNull();
  });
});
