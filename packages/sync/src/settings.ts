/** @file Account settings with their defaults. */

import {
  DatePattern,
  TimeZone,
  type ProgressPlan,
  type Weekday,
} from "@waymark/core";
import { z } from "zod";

import { isoDate } from "./schemas.js";
import type { WorkspaceState } from "./state.js";

/** Minutes before the due time when the automatic reminder goes off, unless changed. */
export const DEFAULT_AUTO_REMINDER = 30;

/** The `autoReminder` value that turns automatic reminders off. */
export const NO_AUTO_REMINDER = "off";

/** A setting's value, or undefined when it was never set. */
function valueOf(
  state: WorkspaceState,
  id:
    | "timeZone"
    | "autoReminder"
    | "email"
    | "dailyPlan"
    | "mutedNews"
    | "progress"
    | "dateFormat"
    | "datePattern",
): string | undefined {
  const setting = state.setting.get(id);
  return setting?.deletedAt === null ? setting.value : undefined;
}

/** Minutes before the due time for the automatic reminder, or null when it is off. */
export function autoReminderOf(state: WorkspaceState): number | null {
  const value = valueOf(state, "autoReminder");
  if (value === NO_AUTO_REMINDER) {
    return null;
  }
  return value !== undefined && /^\d{1,6}$/.test(value)
    ? Number(value)
    : DEFAULT_AUTO_REMINDER;
}

/** Where reminders are emailed, or null when email is off. */
export function emailOf(state: WorkspaceState): string | null {
  const value = valueOf(state, "email") ?? "";
  return value === "" ? null : value;
}

/** The `HH:MM` time of the daily plan, or null when it is off. */
export function dailyPlanOf(state: WorkspaceState): string | null {
  const value = valueOf(state, "dailyPlan") ?? "";
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
}

/** The kinds of news the user does not want to be told. */
export function mutedNewsOf(state: WorkspaceState): ReadonlySet<string> {
  return new Set((valueOf(state, "mutedNews") ?? "").split(","));
}

/** The ways to write dates that have a name; any other is a pattern the account spelled out. */
export const NAMED_DATE_FORMATS = ["month-first", "day-first", "iso"] as const;

/** A way to write dates that has a name. */
export type NamedDateFormat = (typeof NAMED_DATE_FORMATS)[number];

/** The format an account chose for its dates, or null when it chose none that can be used. */
export function dateFormatOf(
  state: WorkspaceState,
): NamedDateFormat | DatePattern | null {
  const value = valueOf(state, "dateFormat") ?? "";
  return (
    DatePattern.parse(valueOf(state, "datePattern") ?? "") ??
    NAMED_DATE_FORMATS.find((name) => name === value) ??
    null
  );
}

/** How a typed `3/4` is read: 3 April once the account writes the day first. */
export function dateOrderOf(state: WorkspaceState): "mdy" | "dmy" {
  const format = dateFormatOf(state);
  const dayFirst =
    format instanceof DatePattern
      ? format.dayBeforeMonth
      : format === "day-first";
  return dayFirst ? "dmy" : "mdy";
}

/** The day an account's weeks start on: Sunday where it writes the month first, as its calendar does. */
export function weekStartOf(state: WorkspaceState): Weekday {
  const format = dateFormatOf(state) ?? "month-first";
  const monthFirst =
    format instanceof DatePattern
      ? format.startsWithMonth
      : format === "month-first";
  return monthFirst ? 0 : 1;
}

/** The account's time zone name, or null when it was never set. */
export function timeZoneNameOf(state: WorkspaceState): string | null {
  return valueOf(state, "timeZone") ?? null;
}

const UTC = new TimeZone("UTC");

/** Zones by name. Making one is slow, and lists ask for theirs once a row. */
const ZONES = new Map<string, TimeZone>();

/** More than there are, so only a caller making names up reaches it. */
const MAX_ZONES = 1000;

/** The account's time zone; UTC when it was never set or is unknown here. */
export function timeZoneOf(state: WorkspaceState): TimeZone {
  const name = timeZoneNameOf(state);
  if (name === null) {
    return UTC;
  }
  const known = ZONES.get(name);
  if (known !== undefined) {
    return known;
  }
  try {
    const zone = new TimeZone(name);
    if (ZONES.size >= MAX_ZONES) {
      ZONES.clear();
    }
    ZONES.set(name, zone);
    return zone;
  } catch {
    return UTC;
  }
}

const goalCount = z.number().int().min(0).max(999);

/** What the `progress` setting holds, as JSON. */
const progressSchema = z.object({
  on: z.boolean(),
  goals: z
    .array(z.object({ from: isoDate, daily: goalCount, weekly: goalCount }))
    .min(1),
  daysOff: z.array(
    z
      .number()
      .int()
      .min(0)
      .max(6)
      .transform((value) => value as Weekday),
  ),
  breaks: z.array(z.object({ from: isoDate, to: isoDate.nullable() })),
});

/** A person's plan, and whether they want to see progress at all. */
export interface ProgressSetting extends ProgressPlan {
  readonly on: boolean;
}

/** The stored plan, or null when progress was never turned on or the value is unreadable. */
export function progressSettingOf(
  state: WorkspaceState,
): ProgressSetting | null {
  try {
    const value: unknown = JSON.parse(valueOf(state, "progress") ?? "null");
    return progressSchema.safeParse(value).data ?? null;
  } catch {
    return null;
  }
}
