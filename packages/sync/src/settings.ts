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
  id: "timeZone" | "autoReminder",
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
