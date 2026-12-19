/** @file Build the commands behind display options, the home view, and account settings. */

import type { DisplaySettings } from "@waymark/core";
import {
  base,
  updateCommand,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { DEFAULT_DISPLAY, type DisplayOptions } from "./arrange.js";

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
    | "palette",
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
