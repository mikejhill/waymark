/** @file Build the commands behind display options, the home view, and account settings. */

import { DatePattern, type DisplaySettings } from "@waymark/core";
import {
  EntityActions,
  type ActionContext,
  type Command,
  type NamedDateFormat,
  type WorkspaceState,
} from "@waymark/sync";

import { DEFAULT_DISPLAY, type DisplayOptions } from "./arrange.ts";
import type { DateFormat } from "./date-text.ts";

/** Commands saving display options for the view with this key. */
export function setDisplay(
  context: ActionContext,
  key: string,
  changes: Partial<DisplayOptions>,
): Command[] {
  if (context.state.display.has(key)) {
    return [
      new EntityActions(context).update({ kind: "display", id: key, changes }),
    ];
  }
  const value: DisplaySettings = {
    ...new EntityActions(context).base(),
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

/** What a swipe across a task does. */
export type SwipeAction =
  "complete" | "schedule" | "select" | "delete" | "none";

/** The swipe actions, in the order they are offered. */
export const SWIPE_ACTIONS: readonly {
  readonly value: SwipeAction;
  readonly label: string;
}[] = [
  { value: "complete", label: "Complete" },
  { value: "schedule", label: "Schedule" },
  { value: "select", label: "Select" },
  { value: "delete", label: "Delete" },
  { value: "none", label: "Nothing" },
];

/** What swiping a task each way does: right completes and left schedules until changed. */
export function swipeActionsOf(state: WorkspaceState): {
  readonly right: SwipeAction;
  readonly left: SwipeAction;
} {
  const read = (
    id: "swipeRight" | "swipeLeft",
    fallback: SwipeAction,
  ): SwipeAction => {
    const saved = state.setting.get(id);
    const known = SWIPE_ACTIONS.find(
      ({ value }) => saved?.deletedAt === null && value === saved.value,
    );
    return known?.value ?? fallback;
  };
  return {
    right: read("swipeRight", "complete"),
    left: read("swipeLeft", "schedule"),
  };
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
    | "folded"
    | "sidebar"
    | "swipeRight"
    | "swipeLeft",
  value: string,
): Command[] {
  if (context.state.setting.has(id)) {
    return [
      new EntityActions(context).update({
        kind: "setting",
        id,
        changes: { value },
      }),
    ];
  }
  return [
    {
      id: context.newId(),
      type: "put",
      target: {
        kind: "setting",
        value: { ...new EntityActions(context).base(), id, value },
      },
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
