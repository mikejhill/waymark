/** @file The keyboard map: one place that lists every shortcut and what it does (P5). */

import type { TaskField } from "./field-help.ts";

/** A field of a task that a key goes to. */
export type KeyedField = Exclude<
  TaskField,
  "title" | "description" | "parent" | "priority" | "duration"
>;

/** A named action the keyboard can trigger. */
export type ShortcutAction =
  | "addTask"
  | "addSubTask"
  | "palette"
  | "next"
  | "previous"
  | "edit"
  | "open"
  | "fold"
  | "unfold"
  | "complete"
  | "completeOn"
  | "focus"
  | "mark"
  | "moveUp"
  | "moveDown"
  | "indent"
  | "outdent"
  | "delete"
  | "priority1"
  | "priority2"
  | "priority3"
  | "priority4"
  | KeyedField
  | "undo"
  | "asText"
  | "taskMenu"
  | "more"
  | "display"
  | "help"
  | "close"
  | "goInbox"
  | "goToday"
  | "goUpcoming"
  | "goEverything"
  | "goManage"
  | "notifications";

/** One shortcut, as it is listed. */
interface Shortcut {
  readonly keys: string;
  readonly description: string;
}

/** Shortcuts for one kind of work. */
export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

/** A key press, reduced to what the map needs. */
export interface KeyPress {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
}

/** What each key does. */
export class Shortcuts {
  /** Every shortcut, as Help and the list of shortcuts show them. Each action has one key (P5). */
  static readonly groups: readonly ShortcutGroup[] = [
    {
      title: "Anywhere",
      shortcuts: [
        { keys: "Q", description: "Add a task" },
        { keys: "/", description: "Search or run a command" },
        { keys: "Ctrl K", description: "The same, also while typing" },
        { keys: "Ctrl Z", description: "Undo" },
        { keys: "?", description: "Show these shortcuts" },
        { keys: "M", description: "More for this list" },
        { keys: "V", description: "Display of this list" },
        { keys: "Ctrl Enter", description: "Save a box of text" },
        { keys: "Esc", description: "One step back" },
      ],
    },
    {
      title: "Lists",
      shortcuts: [
        {
          keys: "↑ / ↓",
          description: "Previous or next task, heading, or Add a task",
        },
        {
          keys: "← / →",
          description: "Close it or go to its parent; open it or go into it",
        },
        {
          keys: "Enter",
          description: "Edit its name, or type in Add a task",
        },
        { keys: "Ctrl ↑ / ↓", description: "Move a task or section" },
        { keys: "Delete", description: "Delete it" },
        { keys: ".", description: "Open its menu" },
      ],
    },
    {
      title: "Tasks",
      shortcuts: [
        { keys: "O", description: "Open the task, then go to its fields" },
        { keys: "E", description: "Complete" },
        { keys: "Shift E", description: "Complete, as done earlier" },
        { keys: "F", description: "Focus on it today, or no longer" },
        { keys: "Shift Q", description: "Add a sub-task" },
        { keys: "X", description: "Select, for changing several" },
        { keys: "Ctrl → / ←", description: "Make a sub-task, or lift it out" },
        { keys: "T", description: "Edit as text" },
        { keys: "P", description: "Project" },
        { keys: "S", description: "Section" },
        { keys: "1 – 4", description: "Priority" },
        { keys: "A", description: "Assignee" },
        { keys: "L", description: "Labels" },
        { keys: "D", description: "Date, time, and repeat" },
        { keys: "Shift D", description: "Deadline" },
        { keys: "R", description: "Reminders" },
      ],
    },
    {
      title: "Open Task",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next field" },
        { keys: "Enter", description: "Edit the field" },
        { keys: "Esc", description: "Stop editing, then back to the list" },
      ],
    },
    {
      title: "New Task",
      shortcuts: [
        { keys: "Tab", description: "Description, then sub-tasks" },
        { keys: "Enter", description: "Add the task" },
        { keys: "Ctrl Enter", description: "Add it, and stay open" },
        { keys: "Alt ↑ / ↓", description: "Move a sub-task up or down" },
      ],
    },
    {
      title: "Description",
      shortcuts: [
        { keys: "Enter", description: "Go on with a list" },
        { keys: "Tab or Shift Tab", description: "Move a list item in or out" },
        { keys: "Ctrl B", description: "Bold" },
        { keys: "Ctrl I", description: "Italic" },
        { keys: "Ctrl Shift P", description: "Preview, or write again" },
      ],
    },
    {
      title: "Go To",
      shortcuts: [
        { keys: "G then I", description: "Inbox" },
        { keys: "G then T", description: "Today" },
        { keys: "G then U", description: "Upcoming" },
        { keys: "G then E", description: "Everything" },
        { keys: "G then M", description: "Manage" },
        { keys: "G then N", description: "Notifications" },
      ],
    },
    {
      title: "Search",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next result" },
        { keys: "Page Up / Down", description: "A page of results back or on" },
        { keys: "Enter", description: "Open it" },
      ],
    },
    {
      title: "Manage",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next row" },
        { keys: "Enter", description: "Open it" },
        { keys: "F2", description: "Rename" },
        { keys: "F", description: "Favorite" },
        { keys: "X", description: "Select, for changing several" },
        { keys: "Ctrl ↑ / ↓", description: "Move it up or down" },
        { keys: ".", description: "Open its menu" },
        { keys: "Delete", description: "Delete what is selected" },
      ],
    },
  ];
  static readonly #single: ReadonlyMap<string, ShortcutAction> = new Map([
    ["q", "addTask"],
    ["Q", "addSubTask"],
    ["/", "palette"],
    ["ArrowDown", "next"],
    ["ArrowUp", "previous"],
    ["Enter", "edit"],
    ["o", "open"],
    ["ArrowLeft", "fold"],
    ["ArrowRight", "unfold"],
    ["e", "complete"],
    ["E", "completeOn"],
    ["f", "focus"],
    ["x", "mark"],
    ["Delete", "delete"],
    ["1", "priority1"],
    ["2", "priority2"],
    ["3", "priority3"],
    ["4", "priority4"],
    ["p", "project"],
    ["s", "section"],
    ["a", "assignee"],
    ["l", "labels"],
    ["d", "due"],
    ["D", "deadline"],
    ["r", "reminders"],
    ["t", "asText"],
    [".", "taskMenu"],
    ["m", "more"],
    ["v", "display"],
    ["?", "help"],
    ["Escape", "close"],
  ]);
  static readonly #afterG: ReadonlyMap<string, ShortcutAction> = new Map([
    ["i", "goInbox"],
    ["t", "goToday"],
    ["u", "goUpcoming"],
    ["e", "goEverything"],
    ["m", "goManage"],
    ["n", "notifications"],
  ]);
  /** The arrows belong to Ctrl, since Alt with one is how a browser goes back and forward. */
  static readonly #withCtrl: ReadonlyMap<string, ShortcutAction> = new Map([
    ["k", "palette"],
    ["z", "undo"],
    ["arrowup", "moveUp"],
    ["arrowdown", "moveDown"],
    ["arrowright", "indent"],
    ["arrowleft", "outdent"],
  ]);

  /** The keys for what a shortcut is described as, the first where there are several; null for none. */
  static keysFor(description: string): string | null {
    const found = Shortcuts.groups
      .flatMap(({ shortcuts }) => shortcuts)
      .find((shortcut) => shortcut.description === description);
    return found?.keys.split(" or ")[0] ?? null;
  }

  /** The action for a key press; `afterG` is true when the previous key was a lone `g`. */
  static actionFor(press: KeyPress, afterG: boolean): ShortcutAction | null {
    if (press.alt) {
      return null;
    }
    if (press.ctrl) {
      return Shortcuts.#withCtrl.get(press.key.toLowerCase()) ?? null;
    }
    return (
      (afterG ? Shortcuts.#afterG : Shortcuts.#single).get(press.key) ?? null
    );
  }
}
