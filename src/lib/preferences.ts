import { getPreferenceValues } from "@vicinae/api";
import type { ParseOptions } from "./parser";

export type EventTarget = "ics" | "google" | "outlook";

export interface RawPreferences {
  weekStartsOn?: string;
  nextWeekday?: string;
  defaultDuration?: string;
  eventTarget?: string;
}

export interface Preferences {
  weekStartsOn: 0 | 1;
  nextWeekday: "upcoming" | "following-week";
  defaultDurationMinutes: number;
  eventTarget: EventTarget;
}

export const EVENT_TARGETS: { value: EventTarget; title: string }[] = [
  { value: "ics", title: "Calendar App (.ics)" },
  { value: "google", title: "Google Calendar" },
  { value: "outlook", title: "Outlook.com" },
];

export function isEventTarget(value: unknown): value is EventTarget {
  return value === "ics" || value === "google" || value === "outlook";
}

/** Normalizes raw preference strings; pure so it can be unit-tested. */
export function normalizePreferences(raw: RawPreferences | undefined): Preferences {
  const r = raw ?? {};
  const duration = Number.parseInt(r.defaultDuration ?? "", 10);
  return {
    weekStartsOn: r.weekStartsOn === "0" ? 0 : 1,
    nextWeekday: r.nextWeekday === "following-week" ? "following-week" : "upcoming",
    defaultDurationMinutes: Number.isFinite(duration) && duration > 0 ? duration : 60,
    eventTarget: isEventTarget(r.eventTarget) ? r.eventTarget : "ics",
  };
}

export function getPreferences(): Preferences {
  let raw: RawPreferences | undefined;
  try {
    raw = getPreferenceValues<RawPreferences>();
  } catch {
    raw = undefined;
  }
  return normalizePreferences(raw);
}

export function parseOptionsFromPreferences(prefs: Preferences, now?: Date): ParseOptions {
  return { now, weekStartsOn: prefs.weekStartsOn, nextWeekday: prefs.nextWeekday };
}
