import { describe, expect, it } from "vitest";
import { parseNaturalDate, tokenize, type ParseOptions, type ParseResult } from "../src/lib/parser";

// Reference: Tuesday 2026-12-08 10:00 America/Toronto
const NOW = new Date(2026, 11, 8, 10, 0, 0);

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdhm = (d: Date) => `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

function all(input: string, opts: ParseOptions = {}): ParseResult[] {
  return parseNaturalDate(input, { now: NOW, ...opts });
}
function top(input: string, opts: ParseOptions = {}): ParseResult {
  const r = all(input, opts);
  if (!r.length) throw new Error(`no parse for ${JSON.stringify(input)}`);
  return r[0]!;
}
/** top result as "YYYY-MM-DD" (date-only) */
function day(input: string, opts: ParseOptions = {}): string {
  const r = top(input, opts);
  expect(r.kind).toBe("date");
  expect(r.start.hasTime).toBe(false);
  return ymd(r.start.date);
}
/** top result as "YYYY-MM-DD HH:MM" (timed) */
function timed(input: string, opts: ParseOptions = {}): string {
  const r = top(input, opts);
  expect(r.kind).toBe("date");
  expect(r.start.hasTime).toBe(true);
  return ymdhm(r.start.date);
}
/** top result as "start..end" */
function range(input: string, opts: ParseOptions = {}): string {
  const r = top(input, opts);
  expect(r.kind).toBe("range");
  const f = (m: { date: Date; hasTime: boolean }) => (m.hasTime ? ymdhm(m.date) : ymd(m.date));
  return `${f(r.start)}..${f(r.end!)}`;
}

describe("environment", () => {
  it("runs in America/Toronto", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/Toronto");
    expect(NOW.getDay()).toBe(2);
  });
});

describe("tokenizer", () => {
  it("lowercases, drops 'the' and punctuation", () => {
    expect(tokenize("  The Day after Tomorrow!! ")).toEqual(["day", "after", "tomorrow"]);
  });
  it("keeps ISO dates and hyphenated number words, splits range dashes", () => {
    expect(tokenize("2027-01-15")).toEqual(["2027-01-15"]);
    expect(tokenize("twenty-one days")).toEqual(["twenty-one", "days"]);
    expect(tokenize("friday 9-5")).toEqual(["friday", "9", "-", "5"]);
    expect(tokenize("9am–5pm")).toEqual(["9am", "-", "5pm"]);
    expect(tokenize("mon -> fri")).toEqual(["mon", "->", "fri"]);
    expect(tokenize("mid-december")).toEqual(["mid", "december"]);
  });
  it("normalises a.m./p.m., o'clock and business days", () => {
    expect(tokenize("at 5 p.m.")).toEqual(["at", "5", "pm"]);
    expect(tokenize("5 o'clock")).toEqual(["5", "oclock"]);
    expect(tokenize("3 business days")).toEqual(["3", "businessdays"]);
  });
});

describe("result shape", () => {
  it("returns well-formed results sorted by confidence", () => {
    const rs = all("next friday");
    expect(rs.length).toBeGreaterThanOrEqual(1);
    expect(rs.length).toBeLessThanOrEqual(5);
    for (const r of rs) {
      expect(r.confidence).toBeGreaterThan(0);
      expect(r.confidence).toBeLessThanOrEqual(1);
      expect(["grammar", "chrono"]).toContain(r.source);
      expect(r.description.length).toBeGreaterThan(0);
      if (r.kind === "date") expect(r.end).toBeUndefined();
      else expect(r.end).toBeDefined();
      if (!r.start.hasTime) {
        expect(r.start.date.getHours()).toBe(0);
        expect(r.start.date.getMinutes()).toBe(0);
      }
    }
    for (let i = 1; i < rs.length; i++) expect(rs[i - 1]!.confidence).toBeGreaterThanOrEqual(rs[i]!.confidence);
  });

  it("de-duplicates identical interpretations", () => {
    const rs = all("tomorrow");
    const keys = rs.map((r) => `${r.kind}|${r.start.date.getTime()}|${r.end?.date.getTime()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("reports grammar source and matched text", () => {
    const r = top("Two Fridays from now");
    expect(r.source).toBe("grammar");
    expect(r.matchedText).toBe("Two Fridays from now");
    expect(r.granularity).toBe("day");
  });

  it("does not mutate the reference date", () => {
    const now = new Date(NOW.getTime());
    parseNaturalDate("in 3 weeks", { now });
    expect(now.getTime()).toBe(NOW.getTime());
  });
});

describe("garbage", () => {
  it.each(["", "   ", "asdfgh qwerty", "hello there", "!!!", "lorem ipsum dolor"])("%j -> []", (input) => {
    expect(all(input)).toEqual([]);
  });
});

describe("anchors", () => {
  it("today / tomorrow / yesterday", () => {
    expect(day("today")).toBe("2026-12-08");
    expect(day("tomorrow")).toBe("2026-12-09");
    expect(day("yesterday")).toBe("2026-12-07");
  });
  it("day after tomorrow / day before yesterday", () => {
    expect(day("the day after tomorrow")).toBe("2026-12-10");
    expect(day("day before yesterday")).toBe("2026-12-06");
  });
  it("tonight and now have times", () => {
    expect(timed("tonight")).toBe("2026-12-08 20:00");
    expect(timed("now")).toBe("2026-12-08 10:00");
    expect(top("now").granularity).toBe("minute");
  });
  it("is tolerant of whitespace, case and punctuation", () => {
    expect(day("  TOMORROW.  ")).toBe("2026-12-09");
    expect(day("tomorrow?")).toBe("2026-12-09");
    expect(day("When is tomorrow?")).toBe("2026-12-09");
  });
});

describe("weekdays", () => {
  it("bare weekday is the next occurrence on/after today", () => {
    expect(day("friday")).toBe("2026-12-11");
    expect(day("this friday")).toBe("2026-12-11");
    expect(day("tuesday")).toBe("2026-12-08");
    expect(day("monday")).toBe("2026-12-14");
    expect(day("fri")).toBe("2026-12-11");
    expect(day("on friday")).toBe("2026-12-11");
  });

  it("next friday honours the nextWeekday option and offers the other reading", () => {
    const up = all("next friday", { nextWeekday: "upcoming" });
    expect(ymd(up[0]!.start.date)).toBe("2026-12-11");
    expect(up.map((r) => ymd(r.start.date))).toContain("2026-12-18");
    expect(up.find((r) => ymd(r.start.date) === "2026-12-18")!.confidence).toBeLessThan(up[0]!.confidence);

    const fw = all("next friday", { nextWeekday: "following-week" });
    expect(ymd(fw[0]!.start.date)).toBe("2026-12-18");
    expect(fw.map((r) => ymd(r.start.date))).toContain("2026-12-11");
  });

  it("next weekday defaults to upcoming", () => {
    expect(day("next friday")).toBe("2026-12-11");
    expect(day("next tuesday")).toBe("2026-12-15");
  });

  it("following-week respects weekStartsOn", () => {
    // Monday-start next week = Dec 14..20, Sunday-start = Dec 13..19
    expect(day("next sunday", { nextWeekday: "following-week", weekStartsOn: 1 })).toBe("2026-12-20");
    expect(day("next sunday", { nextWeekday: "following-week", weekStartsOn: 0 })).toBe("2026-12-13");
  });

  it("last friday is strictly before today", () => {
    expect(day("last friday")).toBe("2026-12-04");
    expect(day("last tuesday")).toBe("2026-12-01");
  });

  it("two Fridays from now", () => {
    expect(day("two Fridays from now")).toBe("2026-12-18");
    expect(day("Two Fridays from now")).toBe("2026-12-18");
    expect(day("TWO FRIDAYS FROM NOW")).toBe("2026-12-18");
    expect(day("2 fridays from today")).toBe("2026-12-18");
    expect(day("in two fridays")).toBe("2026-12-18");
    expect(day("one friday from now")).toBe("2026-12-11");
  });

  it("N weekdays from now counts strictly after today", () => {
    const friday = new Date(2026, 11, 11, 9, 0);
    expect(day("two fridays from now", { now: friday })).toBe("2026-12-25");
    expect(day("2 tuesdays from now")).toBe("2026-12-22");
  });

  it("N weekdays ago", () => {
    expect(day("3 fridays ago")).toBe("2026-11-20");
    expect(day("a tuesday ago")).toBe("2026-12-01");
  });

  it("weekday after next / before last", () => {
    expect(day("friday after next")).toBe("2026-12-18");
    expect(day("the friday after next")).toBe("2026-12-18");
    expect(day("friday before last")).toBe("2026-11-27");
  });

  it("weekday relative to another date", () => {
    // Dec 25 2026 is a Friday; occurrences are counted strictly after it
    expect(day("2 fridays after december 25")).toBe("2027-01-08");
    expect(day("friday after december 25")).toBe("2027-01-01");
  });

  it("weekday of a week period", () => {
    expect(day("friday of next week")).toBe("2026-12-18");
    expect(day("next week friday")).toBe("2026-12-18");
    expect(day("monday next week")).toBe("2026-12-14");
    expect(day("wednesday this week")).toBe("2026-12-09");
  });
});

describe("offsets", () => {
  it("in N days/weeks/months/years", () => {
    expect(day("in 3 days")).toBe("2026-12-11");
    expect(day("in three weeks")).toBe("2026-12-29");
    expect(day("in a week")).toBe("2026-12-15");
    expect(day("in a couple of weeks")).toBe("2026-12-22");
    expect(day("in a few days")).toBe("2026-12-11");
    expect(day("in 2 months")).toBe("2027-02-08");
    expect(day("in 1 year")).toBe("2027-12-08");
    expect(day("in a fortnight")).toBe("2026-12-22");
  });

  it("in N weeks stays a single date", () => {
    const r = top("in 2 weeks");
    expect(r.kind).toBe("date");
    expect(r.granularity).toBe("day");
  });

  it("N units from now / ago / later", () => {
    expect(day("2 weeks from now")).toBe("2026-12-22");
    expect(day("twenty-one days from now")).toBe("2026-12-29");
    expect(day("10 days from today")).toBe("2026-12-18");
    expect(day("3 days ago")).toBe("2026-12-05");
    expect(day("a month ago")).toBe("2026-11-08");
    expect(day("5 days later")).toBe("2026-12-13");
  });

  it("hour/minute offsets have time and are relative to now", () => {
    const r = top("in 2 hours");
    expect(r.start.hasTime).toBe(true);
    expect(ymdhm(r.start.date)).toBe("2026-12-08 12:00");
    expect(r.granularity).toBe("hour");
    expect(timed("in 30 minutes")).toBe("2026-12-08 10:30");
    expect(top("in 30 minutes").granularity).toBe("minute");
    expect(timed("90 minutes ago")).toBe("2026-12-08 08:30");
    expect(timed("an hour and a half from now")).toBe("2026-12-08 11:30");
    expect(timed("in half an hour")).toBe("2026-12-08 10:30");
    expect(timed("in 1 hour and 15 minutes")).toBe("2026-12-08 11:15");
  });

  it("N units after/before/from a date phrase", () => {
    expect(day("a week from friday")).toBe("2026-12-18");
    expect(day("2 weeks after tomorrow")).toBe("2026-12-23");
    expect(day("3 days before december 25")).toBe("2026-12-22");
    expect(day("a week from next monday")).toBe("2026-12-21");
    expect(day("2 days after the day after tomorrow")).toBe("2026-12-12");
  });

  it("offset from a timed base keeps the time", () => {
    expect(timed("2 days after tomorrow at 3pm")).toBe("2026-12-11 15:00");
    expect(timed("3 hours after tomorrow at noon")).toBe("2026-12-09 15:00");
  });

  it("month offsets clamp to month end", () => {
    expect(day("a month after jan 31")).toBe("2027-02-28");
    expect(day("jan 31 + 1 month")).toBe("2027-02-28");
    expect(day("jan 31 plus 1 month")).toBe("2027-02-28");
    // 2028 is a leap year
    expect(day("a month after jan 31 2028")).toBe("2028-02-29");
    expect(day("a year after feb 29 2028")).toBe("2029-02-28");
    const jan31 = new Date(2027, 0, 31, 9);
    expect(day("in 1 month", { now: jan31 })).toBe("2027-02-28");
  });

  it("business days skip weekends", () => {
    expect(day("in 3 business days")).toBe("2026-12-11");
    expect(day("in 4 business days")).toBe("2026-12-14");
    expect(day("5 working days from now")).toBe("2026-12-15");
    expect(day("2 business days ago")).toBe("2026-12-04");
    const friday = new Date(2026, 11, 11, 9);
    expect(day("in 1 business day", { now: friday })).toBe("2026-12-14");
  });
});

describe("periods", () => {
  it("next week respects weekStartsOn", () => {
    expect(range("next week", { weekStartsOn: 1 })).toBe("2026-12-14..2026-12-20");
    expect(range("next week", { weekStartsOn: 0 })).toBe("2026-12-13..2026-12-19");
    expect(top("next week").granularity).toBe("week");
  });
  it("this/last week", () => {
    expect(range("this week")).toBe("2026-12-07..2026-12-13");
    expect(range("last week")).toBe("2026-11-30..2026-12-06");
    expect(range("this week", { weekStartsOn: 0 })).toBe("2026-12-06..2026-12-12");
    expect(range("week after next")).toBe("2026-12-21..2026-12-27");
  });
  it("months and years", () => {
    expect(range("next month")).toBe("2027-01-01..2027-01-31");
    expect(top("next month").granularity).toBe("month");
    expect(range("this month")).toBe("2026-12-01..2026-12-31");
    expect(range("last month")).toBe("2026-11-01..2026-11-30");
    expect(range("next year")).toBe("2027-01-01..2027-12-31");
    expect(top("next year").granularity).toBe("year");
    expect(range("in january")).toBe("2027-01-01..2027-01-31");
    expect(range("february 2028")).toBe("2028-02-01..2028-02-29");
  });
  it("weekends", () => {
    expect(range("this weekend")).toBe("2026-12-12..2026-12-13");
    expect(range("the weekend")).toBe("2026-12-12..2026-12-13");
    expect(range("weekend")).toBe("2026-12-12..2026-12-13");
    expect(range("last weekend")).toBe("2026-12-05..2026-12-06");
    const sunday = new Date(2026, 11, 13, 11);
    expect(range("this weekend", { now: sunday })).toBe("2026-12-12..2026-12-13");
    const saturday = new Date(2026, 11, 12, 11);
    expect(range("this weekend", { now: saturday })).toBe("2026-12-12..2026-12-13");
  });
  it("next weekend follows the nextWeekday option", () => {
    expect(range("next weekend")).toBe("2026-12-12..2026-12-13");
    expect(range("next weekend", { nextWeekday: "following-week" })).toBe("2026-12-19..2026-12-20");
    const sunday = new Date(2026, 11, 13, 11);
    expect(range("next weekend", { now: sunday })).toBe("2026-12-19..2026-12-20");
  });
});

describe("boundaries", () => {
  it("end of next month", () => {
    expect(day("end of next month")).toBe("2027-01-31");
  });
  it("end/start/mid of periods", () => {
    expect(day("end of the month")).toBe("2026-12-31");
    expect(day("end of month")).toBe("2026-12-31");
    expect(day("end of week")).toBe("2026-12-13");
    expect(day("end of the week", { weekStartsOn: 0 })).toBe("2026-12-12");
    expect(day("end of year")).toBe("2026-12-31");
    expect(day("beginning of next week")).toBe("2026-12-14");
    expect(day("start of next month")).toBe("2027-01-01");
    expect(day("mid next month")).toBe("2027-01-15");
    expect(day("middle of next week")).toBe("2026-12-16");
    expect(day("mid-january")).toBe("2027-01-15");
    expect(day("end of february")).toBe("2027-02-28");
  });
});

describe("ordinal weekday of month", () => {
  it("first monday of january", () => {
    expect(day("first monday of january")).toBe("2027-01-04");
    expect(day("the 1st monday in january")).toBe("2027-01-04");
  });
  it("last friday of the month", () => {
    expect(day("last friday of the month")).toBe("2026-12-25");
    expect(day("last friday of next month")).toBe("2027-01-29");
  });
  it("other ordinals", () => {
    expect(day("second tuesday of next month")).toBe("2027-01-12");
    expect(day("third thursday of november")).toBe("2027-11-18");
    expect(day("fourth thursday of november 2026")).toBe("2026-11-26");
  });
  it("rolls month names forward when already past", () => {
    // first monday of december 2026 is Dec 7 (past) -> Dec 6 2027
    expect(day("first monday of december")).toBe("2027-12-06");
    // last friday of december 2026 is Dec 25 (upcoming)
    expect(day("last friday of december")).toBe("2026-12-25");
  });
  it("fifth weekday that does not exist yields no single date", () => {
    const rs = all("fifth monday of february 2027");
    expect(rs.filter((r) => r.kind === "date" && r.source === "grammar")).toEqual([]);
    expect(rs.some((r) => r.start.date.getDate() === 29)).toBe(false);
  });
});

describe("day of month", () => {
  it("the 15th", () => {
    expect(day("the 15th")).toBe("2026-12-15");
    expect(day("the 3rd")).toBe("2027-01-03");
    expect(day("15th of next month")).toBe("2027-01-15");
    expect(day("the 31st", { now: new Date(2027, 1, 10) })).toBe("2027-03-31");
  });
});

describe("times", () => {
  it("tomorrow at 5pm / 5pm tomorrow", () => {
    expect(timed("tomorrow at 5pm")).toBe("2026-12-09 17:00");
    expect(timed("5pm tomorrow")).toBe("2026-12-09 17:00");
    expect(timed("at 5pm tomorrow")).toBe("2026-12-09 17:00");
    expect(timed("tomorrow at 5 p.m.")).toBe("2026-12-09 17:00");
    expect(top("tomorrow at 5pm").granularity).toBe("hour");
  });
  it("friday at noon", () => {
    expect(timed("friday at noon")).toBe("2026-12-11 12:00");
    expect(timed("noon on friday")).toBe("2026-12-11 12:00");
    expect(timed("friday at midnight")).toBe("2026-12-11 00:00");
  });
  it("clock formats", () => {
    expect(timed("tomorrow at 3:30 pm")).toBe("2026-12-09 15:30");
    expect(timed("tomorrow at 15:30")).toBe("2026-12-09 15:30");
    expect(timed("tomorrow at 9am")).toBe("2026-12-09 09:00");
    expect(timed("tomorrow at 5")).toBe("2026-12-09 17:00");
    expect(timed("tomorrow at 5 oclock")).toBe("2026-12-09 17:00");
    expect(top("tomorrow at 3:30 pm").granularity).toBe("minute");
  });
  it("parts of day", () => {
    expect(timed("tomorrow morning")).toBe("2026-12-09 09:00");
    expect(timed("tomorrow in the morning")).toBe("2026-12-09 09:00");
    expect(timed("friday afternoon")).toBe("2026-12-11 15:00");
    expect(timed("this evening")).toBe("2026-12-08 18:00");
    expect(timed("tomorrow night")).toBe("2026-12-09 20:00");
  });
  it("time alone is today", () => {
    expect(timed("at 3pm")).toBe("2026-12-08 15:00");
    expect(timed("noon")).toBe("2026-12-08 12:00");
  });
  it("time with weekday modifiers and offsets", () => {
    expect(timed("next friday at 3pm")).toBe("2026-12-11 15:00");
    expect(timed("two fridays from now at 9am")).toBe("2026-12-18 09:00");
    expect(timed("a week from friday at 10:15am")).toBe("2026-12-18 10:15");
  });
  it("bare numbers without 'at' are not times", () => {
    expect(all("tomorrow 5").filter((r) => r.source === "grammar" && r.start.hasTime)).toEqual([]);
  });
});

describe("absolute dates (chrono)", () => {
  it("december 25", () => {
    const r = top("december 25");
    expect(ymd(r.start.date)).toBe("2026-12-25");
    expect(r.start.hasTime).toBe(false);
  });
  it("ISO date", () => {
    expect(day("2027-01-15")).toBe("2027-01-15");
  });
  it("numeric and with time", () => {
    expect(day("1/15")).toBe("2027-01-15");
    expect(timed("march 3rd at 5pm")).toBe("2027-03-03 17:00");
    expect(timed("december 25 at 5pm")).toBe("2026-12-25 17:00");
  });
  it("past month-day rolls forward", () => {
    expect(day("december 1")).toBe("2027-12-01");
  });
});

describe("ranges", () => {
  it("from tomorrow to in three weeks", () => {
    const r = top("from tomorrow to in three weeks");
    expect(r.kind).toBe("range");
    expect(ymd(r.start.date)).toBe("2026-12-09");
    expect(ymd(r.end!.date)).toBe("2026-12-29");
    expect(r.start.hasTime).toBe(false);
    expect(r.end!.hasTime).toBe(false);
    expect(r.granularity).toBe("day");
    expect(r.matchedText).toBe("from tomorrow to in three weeks");
  });

  it("connector variants", () => {
    expect(range("tomorrow to friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow until friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow till friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow through friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow thru friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow - friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow – friday")).toBe("2026-12-09..2026-12-11");
    expect(range("tomorrow -> friday")).toBe("2026-12-09..2026-12-11");
    expect(range("from tomorrow until in 2 weeks")).toBe("2026-12-09..2026-12-22");
  });

  it("between monday and wednesday", () => {
    expect(range("between monday and wednesday")).toBe("2026-12-14..2026-12-16");
  });

  it("rolls weekday end forward past the start", () => {
    expect(range("friday to tuesday")).toBe("2026-12-11..2026-12-15");
    expect(range("from wednesday to monday")).toBe("2026-12-09..2026-12-14");
  });

  it("relative end is relative to now, not to the start", () => {
    expect(range("from next week to in 3 weeks")).toBe("2026-12-14..2026-12-29");
  });

  it("period endpoints expand to period start/end", () => {
    expect(range("from this week to next month")).toBe("2026-12-07..2027-01-31");
    expect(range("from next week to next month")).toBe("2026-12-14..2027-01-31");
    expect(range("january to march")).toBe("2027-01-01..2027-03-31");
    expect(top("january to march").granularity).toBe("month");
  });

  it("absolute endpoints", () => {
    expect(range("from december 25 to january 2")).toBe("2026-12-25..2027-01-02");
    expect(range("dec 25 - jan 2")).toBe("2026-12-25..2027-01-02");
    expect(range("2027-01-15 to 2027-01-20")).toBe("2027-01-15..2027-01-20");
    expect(range("jan 10 - 15")).toBe("2027-01-10..2027-01-15");
  });

  it("from friday for 3 days", () => {
    expect(range("from friday for 3 days")).toBe("2026-12-11..2026-12-13");
    expect(range("friday for 3 days")).toBe("2026-12-11..2026-12-13");
    expect(range("for 2 weeks starting monday")).toBe("2026-12-14..2026-12-27");
    expect(range("tomorrow for a week")).toBe("2026-12-09..2026-12-15");
    expect(range("tomorrow at 2pm for 3 hours")).toBe("2026-12-09 14:00..2026-12-09 17:00");
  });

  it("next / past N units", () => {
    expect(range("the next 3 days")).toBe("2026-12-08..2026-12-10");
    expect(range("next 2 weeks")).toBe("2026-12-08..2026-12-21");
    expect(range("over the next 3 days")).toBe("2026-12-08..2026-12-10");
    expect(range("the past 3 days")).toBe("2026-12-06..2026-12-08");
    expect(range("last 7 days")).toBe("2026-12-02..2026-12-08");
    expect(range("next 2 hours")).toBe("2026-12-08 10:00..2026-12-08 12:00");
  });

  it("until X", () => {
    expect(range("until friday")).toBe("2026-12-08..2026-12-11");
  });

  it("time ranges", () => {
    expect(range("tomorrow from 2pm to 4pm")).toBe("2026-12-09 14:00..2026-12-09 16:00");
    expect(range("2pm to 4pm tomorrow")).toBe("2026-12-09 14:00..2026-12-09 16:00");
    expect(range("friday 9-5")).toBe("2026-12-11 09:00..2026-12-11 17:00");
    expect(range("friday 9am-5pm")).toBe("2026-12-11 09:00..2026-12-11 17:00");
    expect(range("tomorrow 2-4pm")).toBe("2026-12-09 14:00..2026-12-09 16:00");
    expect(range("tomorrow between 2 and 4pm")).toBe("2026-12-09 14:00..2026-12-09 16:00");
    expect(range("from 10pm to 2am")).toBe("2026-12-08 22:00..2026-12-09 02:00");
    expect(range("9am-5pm")).toBe("2026-12-08 09:00..2026-12-08 17:00");
    expect(top("tomorrow from 2pm to 4pm").granularity).toBe("hour");
  });

  it("timed endpoints on different days", () => {
    expect(range("tomorrow 2pm to friday 4pm")).toBe("2026-12-09 14:00..2026-12-11 16:00");
  });
});

describe("connector splitting does not break single phrases", () => {
  it.each([
    ["a week from friday", "2026-12-18"],
    ["2 weeks from now", "2026-12-22"],
    ["day after tomorrow", "2026-12-10"],
    ["2027-01-15", "2027-01-15"],
    ["two fridays from now", "2026-12-18"],
  ])("%s stays a date", (input, expected) => {
    const r = top(input);
    expect(r.kind).toBe("date");
    expect(ymd(r.start.date)).toBe(expected);
  });
});

describe("partial matches", () => {
  it("finds the date inside a longer sentence", () => {
    const r = top("lunch with bob next friday at noon");
    expect(ymdhm(r.start.date)).toBe("2026-12-11 12:00");
    expect(r.matchedText).toBe("next friday at noon");
    expect(r.confidence).toBeLessThan(0.95);
  });
});

describe("DST (America/Toronto)", () => {
  it("day arithmetic is calendar based across fall-back (2026-11-01)", () => {
    const ref = new Date(2026, 9, 31, 10, 0);
    const r = top("in 2 days", { now: ref });
    expect(ymd(r.start.date)).toBe("2026-11-02");
    expect(r.start.date.getHours()).toBe(0);
    expect(day("tomorrow", { now: ref })).toBe("2026-11-01");
    expect(range("next week", { now: ref })).toBe("2026-11-02..2026-11-08");
  });

  it("day arithmetic is calendar based across spring-forward (2026-03-08)", () => {
    const ref = new Date(2026, 2, 7, 0, 0);
    const r = top("in 2 days", { now: ref });
    expect(ymd(r.start.date)).toBe("2026-03-09");
    expect(r.start.date.getHours()).toBe(0);
    expect(timed("tomorrow at 9am", { now: ref })).toBe("2026-03-08 09:00");
    expect(range("from friday for 3 days", { now: new Date(2026, 2, 5, 12) })).toBe("2026-03-06..2026-03-08");
  });

  it("hour offsets are elapsed time across DST", () => {
    const ref = new Date(2026, 10, 1, 0, 30); // 00:30 EDT
    const r = top("in 2 hours", { now: ref });
    expect(r.start.date.getTime() - ref.getTime()).toBe(2 * 3_600_000);
    expect(r.start.date.getHours()).toBe(1); // 01:30 EST (clocks fell back)
  });

  it("weekday counting across DST lands on midnight", () => {
    const ref = new Date(2026, 9, 27, 10);
    const r = top("two fridays from now", { now: ref });
    expect(ymd(r.start.date)).toBe("2026-11-06");
    expect(r.start.date.getHours()).toBe(0);
  });
});

describe("review regressions", () => {
  const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min);

  it("drops results with invalid / out-of-range dates", () => {
    expect(all("in 1000000 years")).toEqual([]);
    expect(all("in 99999999999999999999 days")).toEqual([]);
  });

  it("today's date typed after noon stays this year (chrono forwardDate)", () => {
    const afternoon = { now: at(2026, 12, 8, 13) };
    expect(day("dec 8", afternoon)).toBe("2026-12-08");
    expect(day("12/8", afternoon)).toBe("2026-12-08");
    expect(range("dec 8 - dec 10", afternoon)).toBe("2026-12-08..2026-12-10");
    expect(range("today to dec 8", afternoon)).toBe("2026-12-08..2026-12-08");
    expect(timed("dec 8 at 5pm", afternoon)).toBe("2026-12-08 17:00");
    expect(day("dec 31", { now: at(2026, 12, 31, 12, 30) })).toBe("2026-12-31");
    expect(day("dec 9", afternoon)).toBe("2026-12-09");
    expect(day("dec 7", afternoon)).toBe("2027-12-07");
  });

  it("a running year-less range is not pushed a year ahead", () => {
    expect(range("dec 30 - jan 2", { now: at(2026, 12, 31, 22) })).toBe("2026-12-30..2027-01-02");
    expect(range("november to january")).toBe("2026-11-01..2027-01-31");
  });

  it("next weekend on Fri/Sat/Sun is the following weekend", () => {
    expect(range("next weekend", { now: at(2026, 12, 11, 10) })).toBe("2026-12-19..2026-12-20");
    expect(range("next weekend", { now: at(2026, 12, 12, 10) })).toBe("2026-12-19..2026-12-20");
    expect(range("next weekend", { now: at(2026, 12, 13, 10) })).toBe("2026-12-19..2026-12-20");
    expect(range("this weekend to next weekend")).toBe("2026-12-12..2026-12-20");
  });

  it("ordinal counts in 'Nth <weekday> from now / after today'", () => {
    expect(day("second friday from now")).toBe("2026-12-18");
    expect(day("2nd friday from now")).toBe("2026-12-18");
    expect(day("the 2nd friday after today")).toBe("2026-12-18");
    expect(day("the second friday")).toBe("2026-12-18");
  });

  it("'tomorrow for 2 hours' keeps tomorrow, never today at noon", () => {
    expect(day("tomorrow for 2 hours")).toBe("2026-12-09");
    expect(all("tomorrow for 2 hours").some((r) => ymd(r.start.date) === "2026-12-08")).toBe(false);
  });

  it("does not anchor 'N units after <unknown>' to now", () => {
    expect(all("2 weeks after easter")).toEqual([]);
    expect(all("3 days before thanksgiving")).toEqual([]);
    expect(all("10 days before my birthday")).toEqual([]);
  });

  it("fixed holidays are anchors", () => {
    expect(day("christmas")).toBe("2026-12-25");
    expect(day("2 weeks after christmas")).toBe("2027-01-08");
    expect(day("3 days before christmas")).toBe("2026-12-22");
    expect(day("10 days before new year's eve")).toBe("2026-12-21");
    expect(day("the day after christmas")).toBe("2026-12-26");
    expect(day("new year's day")).toBe("2027-01-01");
    expect(day("halloween")).toBe("2027-10-31");
  });

  it("never returns a range ending before it starts; relative boundaries re-anchor to A", () => {
    expect(range("from next month to the end of the year")).toBe("2027-01-01..2027-12-31");
    for (const p of ["tomorrow to yesterday", "2027-01-10 to 2027-01-05", "from in 3 days to tomorrow", "from tomorrow to today"]) {
      for (const r of all(p)) {
        if (r.kind === "range") expect(r.end!.date.getTime()).toBeGreaterThanOrEqual(r.start.date.getTime());
      }
    }
  });

  it("'friday in 2 weeks' / 'in 2 weeks on friday' keep the weekday", () => {
    expect(day("friday in 2 weeks")).toBe("2026-12-25");
    expect(day("in 2 weeks on friday")).toBe("2026-12-25");
    expect(day("friday in a week")).toBe("2026-12-18");
  });

  it("bare clock times already past today roll to their next occurrence", () => {
    expect(timed("at midnight")).toBe("2026-12-09 00:00");
    expect(timed("midnight")).toBe("2026-12-09 00:00");
    expect(timed("at 8")).toBe("2026-12-08 20:00");
    expect(timed("at 9am", { now: at(2026, 12, 8, 23, 30) })).toBe("2026-12-09 09:00");
    expect(timed("at 3pm")).toBe("2026-12-08 15:00");
    // explicit dates are untouched
    expect(timed("today at 9am")).toBe("2026-12-08 09:00");
  });

  it("an absolute base of an offset uses its nearest occurrence", () => {
    expect(day("a month after jan 31", { now: at(2028, 2, 28, 10) })).toBe("2028-02-29");
  });
});

describe("round-3 regressions", () => {
  const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min);
  const FRI_EVE = at(2026, 12, 11, 18);
  const LATE = at(2026, 12, 8, 23, 30);

  it("'tonight' + time: midnight/12 is the coming midnight, ambiguous hours are pm", () => {
    for (const p of ["tonight at 12", "midnight tonight", "tonight at midnight"]) {
      expect(timed(p)).toBe("2026-12-09 00:00");
      expect(all(p).some((r) => r.start.hasTime && r.start.date.getHours() === 12)).toBe(false);
    }
    expect(timed("tonight at 9")).toBe("2026-12-08 21:00");
    expect(timed("9pm tonight")).toBe("2026-12-08 21:00");
    expect(timed("tonight at 1am")).toBe("2026-12-09 01:00");
  });

  it("leading-dot and comma decimals keep their value", () => {
    expect(timed("in .5 hours")).toBe("2026-12-08 10:30");
    expect(timed("in 2,5 hours")).toBe("2026-12-08 12:30");
    expect(all("in 2,5 hours").some((r) => ymdhm(r.start.date) === "2026-12-08 15:00")).toBe(false);
    expect(tokenize("dec 8, 2026")).toEqual(["dec", "8", "2026"]);
  });

  it("'<wd> to <wd> next week' applies the qualifier to both endpoints", () => {
    expect(range("wednesday to friday next week")).toBe("2026-12-16..2026-12-18");
    expect(range("thursday through sunday next week")).toBe("2026-12-17..2026-12-20");
    expect(range("wed-fri next week")).toBe("2026-12-16..2026-12-18");
    expect(range("thu-sun next week")).toBe("2026-12-17..2026-12-20");
    expect(range("mon-fri next week")).toBe("2026-12-14..2026-12-18");
    expect(range("wednesday to friday in 2 weeks")).toBe("2026-12-23..2026-12-25");
    expect(tokenize("wed-fri")).toEqual(["wed", "-", "fri"]);
  });

  it("bare 'for <duration>' starts now/today instead of meaning 'in <duration>'", () => {
    expect(range("for 2 hours")).toBe("2026-12-08 10:00..2026-12-08 12:00");
    expect(range("for a week")).toBe("2026-12-08..2026-12-14");
    expect(all("for 2 hours").some((r) => r.kind === "date")).toBe(false);
  });

  it("'friday the 13th' is a Friday falling on the 13th", () => {
    expect(day("friday the 13th")).toBe("2027-08-13");
    expect(day("friday the 13th of august")).toBe("2027-08-13");
  });

  it("'<nth> week of <month>' gives 7-day blocks of that month", () => {
    expect(range("last week of december")).toBe("2026-12-25..2026-12-31");
    expect(range("first week of january")).toBe("2027-01-01..2027-01-07");
    expect(range("second week of next month")).toBe("2027-01-08..2027-01-14");
    expect(top("last week of december").granularity).toBe("week");
  });

  it("H.MM and compact 24h times in the grammar", () => {
    expect(timed("next fri 10.30am")).toBe("2026-12-11 10:30");
    expect(timed("next fri 10.30am", { nextWeekday: "following-week" })).toBe("2026-12-18 10:30");
    expect(timed("tomorrow at 9.30")).toBe("2026-12-09 09:30");
    expect(timed("tomorrow 1030")).toBe("2026-12-09 10:30");
    expect(timed("tomorrow 0930")).toBe("2026-12-09 09:30");
    // a year is never read as a compact time
    expect(day("dec 8 2027")).toBe("2027-12-08");
  });

  it("'this coming friday' is a full match and strictly after today", () => {
    expect(top("this coming friday").matchedText).toBe("this coming friday");
    expect(day("this coming friday")).toBe("2026-12-11");
    expect(day("this coming friday", { now: FRI_EVE })).toBe("2026-12-18");
    expect(day("coming friday", { now: FRI_EVE })).toBe("2026-12-18");
    expect(day("this friday", { now: FRI_EVE })).toBe("2026-12-11");
  });

  it("recurrences are not turned into a single date", () => {
    for (const p of ["every friday", "every 2 weeks", "each monday", "everyday", "every other week"]) expect(all(p)).toEqual([]);
  });

  it("'until <X>' ranges", () => {
    expect(range("until 5pm")).toBe("2026-12-08 10:00..2026-12-08 17:00");
    const r = top("until friday", { now: FRI_EVE });
    expect(r.kind).toBe("date");
    expect(ymd(r.start.date)).toBe("2026-12-11");
    expect(top("until friday").description).toMatch(/^From today until/);
  });

  it("range descriptions match the returned endpoints", () => {
    expect(range("next tuesday through thursday")).toBe("2026-12-15..2026-12-17");
    expect(top("next tuesday through thursday").description).toContain("December 17");
    expect(top("24-26 dec").description).toContain("December 26");
    // a range is not an endpoint of another range
    expect(all("from tomorrow to friday to monday").some((r) => r.kind === "range" && ymd(r.end!.date) === "2026-12-14")).toBe(false);
  });

  it("bare time ranges and 'tonight' that are already past", () => {
    expect(range("9-5", { now: FRI_EVE })).toBe("2026-12-12 09:00..2026-12-12 17:00");
    expect(range("9-5")).toBe("2026-12-08 09:00..2026-12-08 17:00");
    expect(top("tonight", { now: LATE }).description).toMatch(/passed/);
    expect(top("this evening", { now: LATE }).description).toMatch(/past/);
    expect(top("tonight").description).toBe("Tonight");
  });

  it("launcher shorthands", () => {
    expect(timed("eod")).toBe("2026-12-08 17:00");
    expect(timed("end of day")).toBe("2026-12-08 17:00");
    expect(day("next business day", { now: FRI_EVE })).toBe("2026-12-14");
    expect(timed("half past 3")).toBe("2026-12-08 15:30");
    expect(timed("quarter to 5")).toBe("2026-12-08 16:45");
    expect(timed("tomorrow at quarter past 9")).toBe("2026-12-09 09:15");
    expect(day("a week today")).toBe("2026-12-15");
    expect(day("a week tomorrow")).toBe("2026-12-16");
    expect(day("tomorrow week")).toBe("2026-12-16");
    expect(day("monday week")).toBe("2026-12-21");
    expect(timed("same time tomorrow")).toBe("2026-12-09 10:00");
    expect(timed("this time next week")).toBe("2026-12-15 10:00");
    expect(day("next month on the 5th")).toBe("2027-01-05");
  });
});
