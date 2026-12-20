/** @file Build the commands behind display options, the home view, and account settings. */

import { DatePattern, type DisplaySettings } from "@waymark/core";
import {
  base,
  updateCommand,
  type ActionContext,
  type Command,
  type NamedDateFormat,
  type WorkspaceState,
} from "@waymark/sync";

import { DEFAULT_DISPLAY, type DisplayOptions } from "./arrange.js";
import type { DateFormat } from "./date-text.js";

/** Commands saving display options for the view with this key. */
export function setDisplay(
  context: ActionContext,
  key: string,
  changes: Partial<DisplayOptions>,
): Command[] {
  if (context.state.display.has(key)) {
    return [updateCommand(context, { kind: "display", id: key, changes })];
  }
  const value: DisplaySettings = {
    ...base(context),
    ...DEFAULT_DISPLAY,
    ...changes,
    id: key,
  };
  return [
    { id: context.newId(), type: "put", target: { kind: "display", value } },
  ];
}

/** The hash of the view the app opens to; Today unless the user chose another. */
export function homeView(state: WorkspaceState): string {
  const saved = state.setting.get("homeView");
  return saved?.deletedAt === null ? saved.value : "#/today";
}

/** Commands making a view the one the app opens to. */
export function setHomeView(context: ActionContext, hash: string): Command[] {
  return setSetting(context, "homeView", hash);
}

/** Whether the account wants animations; it does until they are turned off. */
export function motionOf(state: WorkspaceState): boolean {
  const saved = state.setting.get("motion");
  return saved?.deletedAt !== null || saved.value !== "off";
}

/** Commands giving an account setting a value. */
export function setSetting(
  context: ActionContext,
  id:
    | "homeView"
    | "timeZone"
    | "autoReminder"
    | "email"
    | "dailyPlan"
    | "mutedNews"
    | "progress"
    | "theme"
    | "palette"
    | "dateFormat"
    | "datePattern"
    | "motion"
    | "folded",
  value: string,
): Command[] {
  if (context.state.setting.has(id)) {
    return [
      updateCommand(context, { kind: "setting", id, changes: { value } }),
    ];
  }
  return [
    {
      id: context.newId(),
      type: "put",
      target: { kind: "setting", value: { ...base(context), id, value } },
    },
  ];
}

/**
 * Commands choosing how dates are written. A pattern is kept beside the named format nearest to
 * it, which devices go by that run a Waymark without patterns.
 */
export function setDateFormat(
  context: ActionContext,
  format: DateFormat,
): Command[] {
  const own = format instanceof DatePattern;
  return [
    ...setSetting(context, "dateFormat", own ? nearestNamed(format) : format),
    ...setSetting(context, "datePattern", own ? format.text : ""),
  ];
}

/** The named format with its parts in the same order. */
function nearestNamed(pattern: DatePattern): NamedDateFormat {
  if (pattern.dayBeforeMonth) {
    return "day-first";
  }
  return pattern.startsWithMonth ? "month-first" : "iso";
}
