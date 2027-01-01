/** @file The icon of each place, the same wherever it is named: in the sidebar, in the search, and on its page (P6). */

import type { FindCommand, ViewRef } from "../workspace/index.ts";
import type { IconName } from "./Icons.tsx";

/** The icon of each place and command. */
export class PlaceIcons {
  /** The icon of each kind of place; those with several faces are told apart below. */
  static readonly #places: Readonly<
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
  static readonly #builtins: Readonly<
    Record<Extract<ViewRef, { kind: "builtin" }>["id"], IconName>
  > = {
    inbox: "inbox",
    today: "sun",
    upcoming: "calendar",
    everything: "rows",
  };
  static readonly #settings: Readonly<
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
  /** The icon of each command of the search. */
  static readonly commands: Readonly<Record<FindCommand, IconName>> = {
    add: "plus",
    speak: "microphone",
    undo: "undo",
    redo: "redo",
    shortcuts: "keyboard",
    team: "people",
    signout: "out",
    page: "out",
  };

  /** The icon of a place. */
  static of(ref: ViewRef): IconName {
    if (ref.kind === "builtin") {
      return PlaceIcons.#builtins[ref.id];
    }
    return ref.kind === "settings"
      ? PlaceIcons.#settings[ref.section]
      : PlaceIcons.#places[ref.kind];
  }
}
