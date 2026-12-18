/** @file Account settings with their defaults. */

import { TimeZone } from "@waymark/core";

import type { WorkspaceState } from "./state.js";

/** Minutes before the due time when the automatic reminder goes off, unless changed. */
export const DEFAULT_AUTO_REMINDER = 30;

/** The `autoReminder` value that turns automatic reminders off. */
export const NO_AUTO_REMINDER = "off";

/** A setting's value, or undefined when it was never set. */
function valueOf(
  state: WorkspaceState,
  id: "timeZone" | "autoReminder" | "email" | "dailyPlan" | "mutedNews",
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

/** The account's time zone name, or null when it was never set. */
export function timeZoneNameOf(state: WorkspaceState): string | null {
  return valueOf(state, "timeZone") ?? null;
}

/** The account's time zone; UTC when it was never set or is unknown here. */
export function timeZoneOf(state: WorkspaceState): TimeZone {
  try {
    return new TimeZone(timeZoneNameOf(state) ?? "UTC");
  } catch {
    return new TimeZone("UTC");
  }
}
