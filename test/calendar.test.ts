import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Moment, ParseResult } from "../src/lib/parser";
import {
  buildICS,
  type CalendarEvent,
  escapeText,
  eventFromResult,
  foldLine,
  googleCalendarUrl,
  outlookCalendarUrl,
  slugify,
  writeIcsFile,
} from "../src/lib/calendar";

const now = new Date(2026, 11, 8, 10, 0, 0);
const opts = { title: "Meeting", defaultDurationMinutes: 60 };

const day = (y: number, m: number, d: number): Moment => ({ date: new Date(y, m - 1, d), hasTime: false });
const at = (y: number, m: number, d: number, h: number, min = 0): Moment => ({
  date: new Date(y, m - 1, d, h, min),
  hasTime: true,
});
function single(start: Moment): ParseResult {
  return { kind: "date", start, granularity: "day", matchedText: "x", description: "x", source: "grammar", confidence: 1 };
}
function range(start: Moment, end: Moment): ParseResult {
  return { ...single(start), kind: "range", end };
}

describe("eventFromResult", () => {
  it("date without time → all-day single day", () => {
    const ev = eventFromResult(single(day(2026, 12, 18)), opts);
    expect(ev).toMatchObject({ allDay: true, title: "Meeting" });
    expect(ev.start).toEqual(new Date(2026, 11, 18));
    expect(ev.end).toEqual(new Date(2026, 11, 19));
  });
  it("date with time → start + default duration", () => {
    const ev = eventFromResult(single(at(2026, 12, 18, 15)), { ...opts, defaultDurationMinutes: 90 });
    expect(ev.allDay).toBe(false);
    expect(ev.start).toEqual(new Date(2026, 11, 18, 15));
    expect(ev.end).toEqual(new Date(2026, 11, 18, 16, 30));
  });
  it("range without times → inclusive all-day", () => {
    const ev = eventFromResult(range(day(2026, 12, 9), day(2026, 12, 29)), opts);
    expect(ev.allDay).toBe(true);
    expect(ev.start).toEqual(new Date(2026, 11, 9));
    expect(ev.end).toEqual(new Date(2026, 11, 30));
  });
  it("all-day range across DST lands on local midnight", () => {
    const ev = eventFromResult(range(day(2027, 3, 13), day(2027, 3, 15)), opts);
    expect(ev.end).toEqual(new Date(2027, 2, 16));
    expect(ev.end.getHours()).toBe(0);
  });
  it("range with both times → start..end", () => {
    const ev = eventFromResult(range(at(2026, 12, 9, 14), at(2026, 12, 9, 16)), opts);
    expect(ev.allDay).toBe(false);
    expect(ev.start).toEqual(new Date(2026, 11, 9, 14));
    expect(ev.end).toEqual(new Date(2026, 11, 9, 16));
  });
  it("only start has time → until end of the end day", () => {
    const ev = eventFromResult(range(at(2026, 12, 9, 15), day(2026, 12, 11)), opts);
    expect(ev.allDay).toBe(false);
    expect(ev.start).toEqual(new Date(2026, 11, 9, 15));
    expect(ev.end).toEqual(new Date(2026, 11, 12));
  });
  it("only end has time → from start of the start day", () => {
    const ev = eventFromResult(range(day(2026, 12, 9), at(2026, 12, 11, 12)), opts);
    expect(ev.allDay).toBe(false);
    expect(ev.start).toEqual(new Date(2026, 11, 9));
    expect(ev.end).toEqual(new Date(2026, 11, 11, 12));
  });
  it("inverted timed range is normalized to the forward span; zero-length falls back to default duration", () => {
    const ev = eventFromResult(range(at(2026, 12, 9, 16), at(2026, 12, 9, 14)), opts);
    expect(ev.start).toEqual(new Date(2026, 11, 9, 14));
    expect(ev.end).toEqual(new Date(2026, 11, 9, 16));
    const zero = eventFromResult(range(at(2026, 12, 9, 16), at(2026, 12, 9, 16)), opts);
    expect(zero.end).toEqual(new Date(2026, 11, 9, 17));
  });
  it("passes location/description, omits empty ones", () => {
    const ev = eventFromResult(single(day(2026, 12, 18)), { ...opts, location: "Montréal", description: "" });
    expect(ev.location).toBe("Montréal");
    expect("description" in ev).toBe(false);
  });
});

describe("escapeText / foldLine", () => {
  it("escapes backslash, semicolon, comma, newlines", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });
  it("leaves short lines alone", () => expect(foldLine("SUMMARY:hi")).toBe("SUMMARY:hi"));
  it("folds ASCII at 75 octets", () => {
    const line = "DESCRIPTION:" + "x".repeat(200);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    for (const p of parts) expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(75);
    expect(Buffer.byteLength(parts[0]!, "utf8")).toBe(75);
    for (const p of parts.slice(1)) expect(p.startsWith(" ") && !p.startsWith("  ")).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
  it("never splits multibyte characters", () => {
    const line = "SUMMARY:" + "é€😀".repeat(40);
    const parts = foldLine(line).split("\r\n");
    for (const p of parts) {
      expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(75);
      expect(p).not.toMatch(/�/);
      // Round-trips through UTF-8 losslessly (no lone surrogates).
      expect(Buffer.from(p, "utf8").toString("utf8")).toBe(p);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
});

describe("buildICS", () => {
  const allDay: CalendarEvent = {
    title: "Trip, part 1; fun",
    start: new Date(2026, 11, 9),
    end: new Date(2026, 11, 30),
    allDay: true,
    location: "Québec, QC",
    description: "Line 1\nLine 2",
  };
  const timed: CalendarEvent = {
    title: "Call",
    start: new Date(2026, 11, 9, 14),
    end: new Date(2026, 11, 9, 16),
    allDay: false,
  };

  it("has required structure with CRLF", () => {
    const ics = buildICS(allDay, { uid: "abc@when-is", now });
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    const lines = ics.split("\r\n");
    expect(lines.slice(0, 6)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//when-is//Vicinae//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
    ]);
    expect(lines).toContain("UID:abc@when-is");
    expect(lines).toContain("DTSTAMP:20261208T150000Z");
    expect(lines).toContain("END:VEVENT");
    expect(lines.at(-2)).toBe("END:VCALENDAR");
  });
  it("all-day uses VALUE=DATE with exclusive end", () => {
    const ics = buildICS(allDay, { uid: "u", now });
    expect(ics).toContain("\r\nDTSTART;VALUE=DATE:20261209\r\n");
    expect(ics).toContain("\r\nDTEND;VALUE=DATE:20261230\r\n");
  });
  it("timed uses UTC Z", () => {
    const ics = buildICS(timed, { uid: "u", now });
    expect(ics).toContain("\r\nDTSTART:20261209T190000Z\r\n");
    expect(ics).toContain("\r\nDTEND:20261209T210000Z\r\n");
    expect(ics).not.toContain("LOCATION");
    expect(ics).not.toContain("DESCRIPTION");
  });
  it("escapes TEXT values", () => {
    const ics = buildICS(allDay, { uid: "u", now });
    expect(ics).toContain("SUMMARY:Trip\\, part 1\\; fun\r\n");
    expect(ics).toContain("LOCATION:Québec\\, QC\r\n");
    expect(ics).toContain("DESCRIPTION:Line 1\\nLine 2\r\n");
  });
  it("folds long lines to <= 75 octets", () => {
    const ics = buildICS({ ...timed, description: "Ünïcødé ".repeat(30) }, { uid: "u", now });
    for (const l of ics.split("\r\n")) expect(Buffer.byteLength(l, "utf8")).toBeLessThanOrEqual(75);
  });
  it("generates unique UIDs by default", () => {
    const uid = (s: string) => s.split("\r\n").find((l) => l.startsWith("UID:"));
    const a = uid(buildICS(timed));
    const b = uid(buildICS(timed));
    expect(a).toMatch(/^UID:[0-9a-f-]{36}@when-is$/);
    expect(a).not.toBe(b);
  });
  it("custom prodId", () => expect(buildICS(timed, { prodId: "-//x//y//EN" })).toContain("PRODID:-//x//y//EN\r\n"));
});

describe("googleCalendarUrl", () => {
  it("all-day uses YYYYMMDD with exclusive end", () => {
    const url = new URL(
      googleCalendarUrl({ title: "A & B", start: new Date(2026, 11, 9), end: new Date(2026, 11, 30), allDay: true }),
    );
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe("A & B");
    expect(url.searchParams.get("dates")).toBe("20261209/20261230");
    expect(url.searchParams.has("details")).toBe(false);
  });
  it("timed uses UTC and encodes text", () => {
    const raw = googleCalendarUrl({
      title: "Lunch #1",
      start: new Date(2026, 11, 9, 12),
      end: new Date(2026, 11, 9, 13),
      allDay: false,
      location: "Café, Montréal",
      description: "a+b=c?",
    });
    expect(raw).not.toMatch(/ |#1/);
    const url = new URL(raw);
    expect(url.searchParams.get("dates")).toBe("20261209T170000Z/20261209T180000Z");
    expect(url.searchParams.get("text")).toBe("Lunch #1");
    expect(url.searchParams.get("location")).toBe("Café, Montréal");
    expect(url.searchParams.get("details")).toBe("a+b=c?");
  });
});

describe("outlookCalendarUrl", () => {
  it("timed", () => {
    const raw = outlookCalendarUrl({
      title: "Call me",
      start: new Date(2026, 11, 9, 14),
      end: new Date(2026, 11, 9, 16),
      allDay: false,
      description: "notes",
    });
    expect(raw.startsWith("https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&")).toBe(true);
    const url = new URL(raw);
    expect(url.searchParams.get("subject")).toBe("Call me");
    expect(url.searchParams.get("startdt")).toBe("2026-12-09T19:00:00Z");
    expect(url.searchParams.get("enddt")).toBe("2026-12-09T21:00:00Z");
    expect(url.searchParams.get("allday")).toBe("false");
    expect(url.searchParams.get("body")).toBe("notes");
  });
  it("all-day", () => {
    const url = new URL(
      outlookCalendarUrl({ title: "Off", start: new Date(2026, 11, 9), end: new Date(2026, 11, 30), allDay: true }),
    );
    expect(url.searchParams.get("startdt")).toBe("2026-12-09");
    expect(url.searchParams.get("enddt")).toBe("2026-12-30");
    expect(url.searchParams.get("allday")).toBe("true");
  });
});

describe("slugify / writeIcsFile", () => {
  it("slugifies titles", () => {
    expect(slugify("Réunion d'équipe: Q1!")).toBe("reunion-d-equipe-q1");
    expect(slugify("!!!")).toBe("event");
    expect(slugify("x".repeat(80)).length).toBe(50);
  });
  it("writes an .ics file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "when-is-test-"));
    try {
      const ev: CalendarEvent = { title: "Team Sync", start: new Date(2026, 11, 9, 14), end: new Date(2026, 11, 9, 15), allDay: false };
      const path = await writeIcsFile(ev, join(dir, "nested"));
      expect(basename(path)).toMatch(/^team-sync-\d+\.ics$/);
      const content = await readFile(path, "utf8");
      expect(content.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
      expect(content).toContain("SUMMARY:Team Sync\r\n");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("review regressions", () => {
  it("escapeText strips control characters other than tab", () => {
    expect(escapeText("a\u0000b\u000bc\u007fd\te")).toBe("abcd\te");
    const ics = buildICS({ title: "x\u0000y", start: new Date(2026, 11, 9), end: new Date(2026, 11, 10), allDay: true }, { uid: "u", now });
    expect(ics).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
    expect(ics).toContain("SUMMARY:xy\r\n");
  });

  it("timed events start/end on whole minutes", () => {
    const r = single({ date: new Date(2026, 11, 8, 12, 0, 12, 345), hasTime: true });
    const ev = eventFromResult(r, opts);
    expect(ev.start).toEqual(new Date(2026, 11, 8, 12, 0, 0, 0));
    expect(ev.end).toEqual(new Date(2026, 11, 8, 13, 0, 0, 0));
  });

  it("reversed ranges become the forward span (matches formatDuration)", () => {
    const allDay = eventFromResult(range(day(2026, 12, 9), day(2026, 12, 7)), opts);
    expect(allDay).toMatchObject({ allDay: true, start: new Date(2026, 11, 7), end: new Date(2026, 11, 10) });
    const timed = eventFromResult(range(at(2026, 12, 9, 15), at(2026, 12, 9, 14)), opts);
    expect(timed).toMatchObject({ allDay: false, start: new Date(2026, 11, 9, 14), end: new Date(2026, 11, 9, 15) });
  });

  it("default .ics location is private to the user", async () => {
    const root = await mkdtemp(join(tmpdir(), "when-is-test-"));
    const saved = { xdg: process.env.XDG_RUNTIME_DIR, tmp: process.env.TMPDIR };
    const ev: CalendarEvent = { title: "Private", start: new Date(2026, 11, 9, 14), end: new Date(2026, 11, 9, 15), allDay: false };
    try {
      process.env.XDG_RUNTIME_DIR = join(root, "run");
      await mkdir(join(root, "run"), { mode: 0o700 });
      const p1 = await writeIcsFile(ev);
      expect(p1.startsWith(join(root, "run", "when-is") + "/")).toBe(true);
      expect((await stat(p1)).mode & 0o777).toBe(0o600);
      expect((await stat(join(root, "run", "when-is"))).mode & 0o777).toBe(0o700);

      delete process.env.XDG_RUNTIME_DIR;
      process.env.TMPDIR = join(root, "tmp");
      await mkdir(join(root, "tmp"));
      // a squatted, unwritable shared directory must not break writing
      await mkdir(join(root, "tmp", "when-is"), { mode: 0o555 });
      const p2 = await writeIcsFile(ev);
      expect(p2.startsWith(join(root, "tmp", "when-is-"))).toBe(true);
      expect((await stat(p2)).mode & 0o777).toBe(0o600);
      expect((await stat(dirname(p2))).mode & 0o777).toBe(0o700);
    } finally {
      if (saved.xdg === undefined) delete process.env.XDG_RUNTIME_DIR;
      else process.env.XDG_RUNTIME_DIR = saved.xdg;
      if (saved.tmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved.tmp;
      await rm(root, { recursive: true, force: true });
    }
  });
});
