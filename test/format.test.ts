import { describe, expect, it } from "vitest";
import type { Moment, ParseResult } from "../src/lib/parser";
import {
  calendarDayDiff,
  copyFormats,
  formatDuration,
  formatMoment,
  formatRelative,
  formatResultTitle,
  toISO,
  toRFC2822,
} from "../src/lib/format";

const now = new Date(2026, 11, 8, 10, 0, 0); // Tue 2026-12-08 10:00 America/Toronto

const day = (y: number, m: number, d: number): Moment => ({ date: new Date(y, m - 1, d), hasTime: false });
const at = (y: number, m: number, d: number, h: number, min = 0): Moment => ({
  date: new Date(y, m - 1, d, h, min),
  hasTime: true,
});

function single(start: Moment): ParseResult {
  return {
    kind: "date",
    start,
    granularity: start.hasTime ? "hour" : "day",
    matchedText: "x",
    description: "x",
    source: "grammar",
    confidence: 1,
  };
}
function range(start: Moment, end: Moment): ParseResult {
  return { ...single(start), kind: "range", end };
}

describe("toISO", () => {
  it("date only", () => expect(toISO(day(2026, 12, 18))).toBe("2026-12-18"));
  it("timed, local offset (EST)", () => expect(toISO(at(2026, 12, 18, 15))).toBe("2026-12-18T15:00:00-05:00"));
  it("timed, local offset (EDT)", () => expect(toISO(at(2027, 7, 1, 9, 5))).toBe("2027-07-01T09:05:00-04:00"));
});

describe("toRFC2822", () => {
  it("formats local time with numeric offset", () =>
    expect(toRFC2822(new Date(2026, 11, 18, 15, 0, 0))).toBe("Fri, 18 Dec 2026 15:00:00 -0500"));
});

describe("calendarDayDiff", () => {
  it("is DST-safe", () => expect(calendarDayDiff(new Date(2027, 2, 13), new Date(2027, 2, 15))).toBe(2));
});

describe("formatMoment / formatResultTitle", () => {
  it("date without time", () => {
    const s = formatMoment(day(2026, 12, 18));
    expect(s).toMatch(/Fri/);
    expect(s).toMatch(/Dec/);
    expect(s).toMatch(/18/);
    expect(s).toMatch(/2026/);
    expect(s).not.toMatch(/\d:\d\d/);
  });
  it("date with time includes clock", () => expect(formatMoment(at(2026, 12, 18, 15))).toMatch(/3:00/));
  it("withWeekday false omits weekday", () => expect(formatMoment(day(2026, 12, 18), { withWeekday: false })).not.toMatch(/Fri/));
  it("single result title equals formatMoment", () =>
    expect(formatResultTitle(single(day(2026, 12, 18)))).toBe(formatMoment(day(2026, 12, 18))));
  it("range in same year omits start year", () => {
    const t = formatResultTitle(range(day(2026, 12, 9), day(2026, 12, 29)));
    const [a, b] = t.split(" → ");
    expect(a).not.toMatch(/2026/);
    expect(b).toMatch(/2026/);
  });
  it("range across years keeps both years", () => {
    const t = formatResultTitle(range(day(2026, 12, 28), day(2027, 1, 3)));
    expect(t).toMatch(/2026.* → .*2027/);
  });
  it("same-day timed range collapses", () => {
    const t = formatResultTitle(range(at(2026, 12, 9, 14), at(2026, 12, 9, 16)));
    const [, b] = t.split(" → ");
    expect(b).toMatch(/^4:00/);
  });
});

describe("formatRelative", () => {
  const rel = (m: Moment) => formatRelative(single(m), now);
  it("today / tomorrow / yesterday", () => {
    expect(rel(day(2026, 12, 8))).toBe("today");
    expect(rel(day(2026, 12, 9))).toBe("tomorrow");
    expect(rel(day(2026, 12, 7))).toBe("yesterday");
  });
  it("days", () => {
    expect(rel(day(2026, 12, 18))).toBe("in 10 days");
    expect(rel(day(2026, 12, 3))).toBe("5 days ago");
    expect(rel(day(2026, 12, 25))).toBe("in 17 days");
  });
  it("weeks when exact multiple", () => {
    expect(rel(day(2026, 12, 29))).toBe("in 3 weeks");
    expect(rel(day(2026, 11, 17))).toBe("3 weeks ago");
    expect(rel(day(2026, 12, 15))).toBe("in 7 days");
  });
  it("months and years", () => {
    expect(rel(day(2027, 3, 8))).toBe("in about 3 months");
    expect(rel(day(2028, 12, 8))).toBe("in about 2 years");
  });
  it("timed within the day", () => {
    expect(rel(at(2026, 12, 8, 12))).toBe("in 2 hours");
    expect(rel(at(2026, 12, 8, 10, 30))).toBe("in 30 minutes");
    expect(rel(at(2026, 12, 8, 11, 30))).toBe("in 1 hour 30 minutes");
    expect(rel(at(2026, 12, 8, 7))).toBe("3 hours ago");
    expect(rel(at(2026, 12, 8, 10))).toBe("now");
  });
  it("timed on later day uses day wording", () => expect(rel(at(2026, 12, 10, 15))).toBe("in 2 days"));
  it("timed tomorrow more than 12h away says tomorrow", () => expect(rel(at(2026, 12, 9, 1))).toBe("tomorrow"));
  it("timed after midnight but within 12h uses hours", () =>
    expect(formatRelative(single(at(2026, 12, 9, 1)), new Date(2026, 11, 8, 22))).toBe("in 3 hours"));
  it("future range", () =>
    expect(formatRelative(range(day(2026, 12, 9), day(2026, 12, 29)), now)).toBe("starts tomorrow · ends in 3 weeks"));
  it("ongoing range", () =>
    expect(formatRelative(range(day(2026, 12, 6), day(2026, 12, 13)), now)).toBe("started 2 days ago · ends in 5 days"));
  it("range ending today is still ongoing", () =>
    expect(formatRelative(range(day(2026, 12, 1), day(2026, 12, 8)), now)).toBe("started 7 days ago · ends today"));
  it("past range", () =>
    expect(formatRelative(range(day(2026, 11, 24), day(2026, 12, 7)), now)).toBe("started 2 weeks ago · ended yesterday"));
});

describe("formatDuration", () => {
  it("undefined for single dates", () => expect(formatDuration(single(day(2026, 12, 18)))).toBeUndefined());
  it("inclusive day count", () => {
    expect(formatDuration(range(day(2026, 12, 9), day(2026, 12, 29)))).toBe("21 days");
    expect(formatDuration(range(day(2026, 12, 9), day(2026, 12, 9)))).toBe("1 day");
  });
  it("inclusive across DST change", () => expect(formatDuration(range(day(2027, 3, 13), day(2027, 3, 15)))).toBe("3 days"));
  it("timed ranges", () => {
    expect(formatDuration(range(at(2026, 12, 9, 14), at(2026, 12, 9, 16)))).toBe("2 hours");
    expect(formatDuration(range(at(2026, 12, 9, 14), at(2026, 12, 9, 15, 30)))).toBe("1 hour 30 minutes");
    expect(formatDuration(range(at(2026, 12, 9, 9), at(2026, 12, 10, 11)))).toBe("1 day 2 hours");
  });
});

describe("copyFormats", () => {
  it("single date", () => {
    const f = copyFormats(single(day(2026, 12, 18)), now);
    const get = (l: string) => f.find((x) => x.label === l)?.value;
    expect(get("Human Readable")).toBe(formatMoment(day(2026, 12, 18)));
    expect(get("ISO 8601")).toBe("2026-12-18");
    expect(get("Unix Timestamp")).toBe(String(new Date(2026, 11, 18).getTime() / 1000));
    expect(get("RFC 2822")).toBe("Fri, 18 Dec 2026 00:00:00 -0500");
    expect(get("Days From Now")).toBe("10");
  });
  it("range", () => {
    const f = copyFormats(range(day(2026, 12, 9), day(2026, 12, 29)), now);
    const get = (l: string) => f.find((x) => x.label === l)?.value;
    expect(get("ISO 8601 Range")).toBe("2026-12-09/2026-12-29");
    expect(get("Days From Now (Start)")).toBe("1");
    expect(get("Days From Now (End)")).toBe("21");
    expect(get("Duration")).toBe("21 days");
    for (const x of f) expect(x.value.length).toBeGreaterThan(0);
  });
});

describe("review regressions", () => {
  it("formatDuration counts calendar days across DST changes", () => {
    expect(formatDuration(range(at(2027, 3, 13, 10), at(2027, 3, 15, 10)))).toBe("2 days");
    expect(formatDuration(range(at(2027, 11, 6, 10), at(2027, 11, 8, 10)))).toBe("2 days");
    expect(formatDuration(range(at(2027, 3, 13, 10), at(2027, 3, 15, 9)))).toBe("1 day 23 hours");
    expect(formatDuration(range(at(2026, 12, 9, 14), at(2026, 12, 9, 16, 30)))).toBe("2 hours 30 minutes");
  });

  it("formatDuration describes a reversed range as the forward span", () => {
    expect(formatDuration(range(day(2026, 12, 9), day(2026, 12, 7)))).toBe("3 days");
    expect(formatDuration(range(at(2026, 12, 9, 15), at(2026, 12, 9, 14)))).toBe("1 hour");
  });

  it("formatRelative never says 'in 60 minutes'", () => {
    const m = (ms: number): Moment => ({ date: new Date(now.getTime() + ms), hasTime: true });
    expect(formatRelative(single(m(59.5 * 60_000)), now)).toBe("in 1 hour");
    expect(formatRelative(single(m(3585_000)), now)).toBe("in 1 hour");
    expect(formatRelative(single(m(59 * 60_000)), now)).toBe("in 59 minutes");
    expect(formatRelative(single(m(-59.6 * 60_000)), now)).toBe("1 hour ago");
  });
});
