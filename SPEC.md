# When Is — implementation spec (internal contract)

Vicinae extension (Vicinae v0.30.1, `@vicinae/api` 0.30.1 — read its types in
`node_modules/@vicinae/api/dist/api/**/*.d.ts`; it is a Raycast-like React API: `List`, `Form`,
`Detail`, `ActionPanel`, `Action`, `Icon`, `Color`, `Toast`, `showToast`, `Clipboard`, `open`,
`getPreferenceValues`, `useNavigation`, …). Build with `vici build` (bundles `src/<command>.tsx`
with esbuild). Node is only available via `nix shell nixpkgs#nodejs_22 -c <cmd>`.

Commands:
- `npm run typecheck`  (tsc --noEmit)
- `npm test`           (vitest, TZ pinned to America/Toronto)
- `npm run build -- -o /tmp/when-is-build`  (never build into the real vicinae dir during dev)

## Modules & ownership

| File | Purpose |
|---|---|
| `src/lib/numbers.ts` | number words → numbers |
| `src/lib/parser.ts` | natural-language → `ParseResult[]` (pure, no Vicinae imports) |
| `src/lib/format.ts` | human formatting of results (pure) |
| `src/lib/calendar.ts` | event derivation, ICS, web calendar URLs, writing .ics file (pure except `writeIcsFile`) |
| `src/lib/preferences.ts` | typed wrapper around `getPreferenceValues` |
| `src/components/*.tsx` | shared UI (result list item, event form) |
| `src/when-is.tsx` | main command (List) |
| `src/create-event.tsx` | event-creation command (Form) |
| `test/*.test.ts` | vitest tests for all pure modules |

`src/lib/*` must not import `@vicinae/api` (except `preferences.ts`) so it stays unit-testable.

## Core types (`src/lib/parser.ts`) — DO NOT change signatures without updating all users

```ts
export type Granularity = "minute" | "hour" | "day" | "week" | "month" | "year";

export interface Moment {
  date: Date;          // local time. If !hasTime, set to 00:00:00.000 local.
  hasTime: boolean;    // true when a clock time was specified/implied (e.g. "at 3pm", "in 2 hours")
}

export interface ParseResult {
  kind: "date" | "range";
  start: Moment;
  end?: Moment;        // present iff kind === "range". For all-day ranges, end is the LAST day (inclusive).
  granularity: Granularity; // granularity of the phrase ("next week" -> "week", "in 3 hours" -> "hour")
  matchedText: string; // portion of input that was understood
  description: string; // short human explanation, e.g. "2nd Friday after today"
  source: "grammar" | "chrono";
  confidence: number;  // 0..1, results sorted descending
}

export interface ParseOptions {
  now?: Date;                     // default new Date()
  weekStartsOn?: 0 | 1;           // 0 = Sunday, 1 = Monday (default 1)
  nextWeekday?: "upcoming" | "following-week"; // meaning of "next Friday" (default "upcoming")
}

export function parseNaturalDate(input: string, options?: ParseOptions): ParseResult[];
```

Return `[]` when nothing parses. Return at most ~5 results, best first, de-duplicated (same
kind+start+end). Ambiguous phrases produce several results (e.g. "next Friday" → primary per
`nextWeekday` option, the other meaning as a secondary result with lower confidence).

## Parsing semantics (reference date in tests: Tuesday 2026-12-08 10:00 America/Toronto)

Case-insensitive, tolerant of extra whitespace, trailing punctuation, "the", commas.
Numbers may be digits, words ("two", "twenty-one", "a", "an", "a couple (of)" = 2, "a few" = 3),
or ordinals ("2nd", "second").

Single dates (grammar):
- today, tomorrow, yesterday, tonight (today 20:00 hasTime), "the day after tomorrow", "the day before yesterday", now (hasTime).
- weekday: "friday" / "this friday" → next occurrence on/after today (today if today is that day); "next friday" → see option; "last friday" → most recent strictly before today.
- **"N <weekday>s from now/from today"**, "in N <weekday>s": the N-th occurrence strictly after today. "two Fridays from now" on Tue 2026-12-08 → Fri 2026-12-18. If today is Friday, "two Fridays from now" → today+14.
- "N <weekday>s ago" → N-th occurrence strictly before today.
- "<weekday> after next" → second occurrence strictly after today.
- "in N <unit>", "N <unit> from now/today/tomorrow/<any date phrase>", "N <unit> after/before <date phrase>", "N <unit> ago", "a week from friday". Units: minute(s)/min(s), hour(s)/hr(s), day(s), week(s)/wk(s), fortnight(s), month(s), year(s), plus "business/working day(s)" (skip Sat/Sun). Minute/hour offsets set hasTime=true and are relative to now; day+ offsets are date-only (granularity day) unless the base has a time.
- Month offsets clamp to month end (Jan 31 + 1 month = Feb 28/29).
- Periods (produce kind "range" with granularity week/month/year/weekend): "this/next/last week" (respecting weekStartsOn), "this/next/last month", "this/next/last year", "this weekend"/"next weekend"/"the weekend" (Sat–Sun; "this weekend" on a Sunday = the current weekend), "in N weeks" stays a single date (it is an offset, not a period).
- Boundaries: "end of (the) week/month/year", "end of next month", "beginning/start of next week", "mid next month" (15th) → single dates.
- "the first/second/third/fourth/last <weekday> of/in <month name | next month | this month>" → single date; month names roll forward to next year if already past.
- Times: "at 3pm", "at 3:30 pm", "at 15:30", "at noon", "at midnight", "in the morning" (09:00), "afternoon" (15:00), "evening" (18:00), "tonight" (20:00); time may prefix or suffix the date phrase: "tomorrow at 5pm", "5pm tomorrow", "friday at noon".
- Absolute dates are delegated to chrono-node (`chrono.casual` / `chrono.parse(text, now, { forwardDate: true })`): "december 25", "march 3rd at 5pm", "2027-01-15", "1/15", "the 15th".

Ranges (kind "range"):
- Connectors: "from A to B", "A to B", "A until/till/til/through/thru B", "between A and B", "A - B" / "A – B", "A -> B".
- Each endpoint is parsed recursively with the full single-date grammar (+ chrono fallback). If an endpoint itself parses to a period range, the range start = period start (for A) and range end = period end (for B). "from tomorrow to in three weeks" on 2026-12-08 → 2026-12-09 … 2026-12-29.
- Relative end: "from friday for 3 days" / "friday for 3 days" → Fri..Sun (inclusive, N days long); "for 2 weeks starting monday", "the next 3 days" (today..today+2), "the next N weeks", "the past/last N days" (today-N+1..today? — use today-(N-1)..today).
- Time ranges: "tomorrow from 2pm to 4pm", "friday 9-5" (09:00–17:00), "2pm to 4pm tomorrow".
- B earlier than A: if B has no explicit year/absolute anchor and is a weekday/month name, roll B forward until ≥ A; otherwise keep but lower confidence.
- If endpoint B is relative ("in three weeks"), it is relative to NOW (not to A), except "for N <unit>" which is relative to A.

Fallback: if the grammar produces nothing, use chrono-node results (map `start`/`end`, `isCertain('hour')` → hasTime). Also, when the grammar succeeds but chrono finds a different interpretation, include chrono's as a lower-confidence alternative (dedupe).

## `src/lib/format.ts`

```ts
export function formatMoment(m: Moment, opts?: { withWeekday?: boolean }): string; // "Fri, Dec 18, 2026" / "Fri, Dec 18, 2026, 3:00 PM"
export function formatResultTitle(r: ParseResult): string;  // date or "Wed, Dec 9 → Tue, Dec 29, 2026"
export function formatRelative(r: ParseResult, now: Date): string; // "in 10 days", "tomorrow", "3 weeks ago", "starts tomorrow"
export function formatDuration(r: ParseResult): string | undefined; // ranges: "21 days" / "2 hours"; inclusive day count for all-day
export function toISO(m: Moment): string;   // "2026-12-18" if !hasTime else local ISO w/ offset "2026-12-18T15:00:00-05:00"
export function copyFormats(r: ParseResult, now: Date): { label: string; value: string }[]; // ISO, human, unix ts, days-until, etc.
```
Use `Intl.DateTimeFormat` with the system locale default (`undefined`) for human strings; ISO must be locale-independent.

## `src/lib/calendar.ts`

```ts
export interface CalendarEvent {
  title: string;
  start: Date;
  end: Date;           // exclusive end. All-day: midnight of the day AFTER the last day.
  allDay: boolean;
  location?: string;
  description?: string;
}
export function eventFromResult(r: ParseResult, opts: { title: string; defaultDurationMinutes: number; location?: string; description?: string }): CalendarEvent;
//  date w/o time -> all-day single day; date with time -> start + defaultDuration;
//  range w/o times -> all-day inclusive; range with times -> start..end (if only one side has time, treat other side sensibly).
export function buildICS(ev: CalendarEvent, opts?: { uid?: string; now?: Date; prodId?: string }): string;
//  RFC 5545: CRLF line endings, 75-octet line folding (UTF-8 aware), TEXT escaping (\\ ; , \n),
//  VALUE=DATE for all-day, UTC "Z" timestamps for timed events, DTSTAMP, UID, PRODID, VERSION:2.0, CALSCALE:GREGORIAN, METHOD:PUBLISH.
export function googleCalendarUrl(ev: CalendarEvent): string;  // https://calendar.google.com/calendar/render?action=TEMPLATE&text=…&dates=…&details=…&location=…
export function outlookCalendarUrl(ev: CalendarEvent): string; // https://outlook.live.com/calendar/0/deeplink/compose?subject=…&startdt=…&enddt=…&allday=…
export function writeIcsFile(ev: CalendarEvent, dir?: string): Promise<string>; // writes to os.tmpdir()/when-is/<slug>-<ts>.ics, returns path
```

## Preferences (extension-level, in package.json `preferences`)

- `weekStartsOn` dropdown: "1" Monday (default) | "0" Sunday
- `nextWeekday` dropdown: "upcoming" (default) | "following-week"
- `defaultDuration` dropdown (minutes): 15/30/60 (default)/90/120
- `eventTarget` dropdown: "ics" (open .ics with default calendar app, default) | "google" | "outlook"

## UI

`when-is` (List): `filtering={false}`, `onSearchTextChange`, `isShowingDetail` when results exist,
placeholder like `Try "two Fridays from now" or "from tomorrow to in three weeks"`.
Each result → `List.Item` (title = formatted result, subtitle/accessory = relative + duration,
icon Calendar vs. range icon) with `detail` (`List.Item.Detail` with metadata: start, end, duration,
ISO, weekday, week number, matched text, interpretation, source). Actions: **Create Event**
(push event form prefilled), Copy formats (submenu or several `Action.CopyToClipboard`), Open in
Google Calendar day view, Copy ISO. Empty search → a section of clickable example phrases (action sets search text)
plus "today" info. No-match → `List.EmptyView` with hint.

`create-event` (Form): Title, When (text field, live parse preview via `Form.Description`),
dropdown to choose among interpretations if several, All-day checkbox (defaults from parse),
Location, Notes, target dropdown (defaults to pref). Submit: build event, then per target:
ics → `writeIcsFile` + `open(path)`; google/outlook → `open(url)`; toast on success/failure;
secondary action: copy ICS / save ICS to ~/Downloads. The same `EventForm` component is reused when
pushing from `when-is` with prefilled phrase/result.
