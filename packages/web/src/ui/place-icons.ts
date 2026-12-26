/** @file The icon of each place, the same wherever it is named: in the sidebar, in the search, and on its page (P6). */

import type { FindCommand, ViewRef } from "../workspace/index.ts";
import type { IconName } from "./icons.tsx";

/** The icon of each kind of place; those with several faces are told apart below. */
const PLACES: Readonly<
  Record<Exclude<ViewRef["kind"], "builtin" | "settings">, IconName>
> = {
  project: "folder",
  team: "people",
  label: "tag",
  saved: "filter",
  query: "filter",
  trash: "trash",
  completed: "done",
  templates: "copy",
  notifications: "bell",
  help: "help",
  manage: "board",
  changes: "text",
  progress: "chart",
  history: "clock",
};

const BUILTINS: Readonly<
  Record<Extract<ViewRef, { kind: "builtin" }>["id"], IconName>
> = {
  inbox: "inbox",
  today: "sun",
  upcoming: "calendar",
  everything: "rows",
};

const SETTINGS: Readonly<
  Record<Extract<ViewRef, { kind: "settings" }>["section"], IconName>
> = {
  general: "gear",
  appearance: "sun",
  notifications: "bell",
  security: "shield",
  people: "people",
  data: "inbox",
  integrations: "link",
};

/** The icon of a place. */
export function iconOf(ref: ViewRef): IconName {
  if (ref.kind === "builtin") {
    return BUILTINS[ref.id];
  }
  return ref.kind === "settings" ? SETTINGS[ref.section] : PLACES[ref.kind];
}

/** The icon of each command of the search. */
export const COMMAND_ICONS: Readonly<Record<FindCommand, IconName>> = {
  add: "plus",
  undo: "undo",
  shortcuts: "keyboard",
  team: "people",
  signout: "out",
};
