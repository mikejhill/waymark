/** @file The keyboard map: one place that lists every shortcut and what it does (P5). */

import type { TaskField } from "./field-help.js";

/** A field of a task that a key goes to. */
export type KeyedField = Exclude<
  TaskField,
  "title" | "description" | "parent" | "priority" | "duration"
>;

/** A named action the keyboard can trigger. */
export type ShortcutAction =
  | "addTask"
  | "palette"
  | "next"
  | "previous"
  | "open"
  | "editTitle"
  | "complete"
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
export interface Shortcut {
  readonly keys: string;
  readonly description: string;
}

/** Shortcuts for one kind of work. */
export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

/** Every shortcut, as Help and the list of shortcuts show them. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Anywhere",
    shortcuts: [
      { keys: "N or Q", description: "Add a Task" },
      { keys: "Ctrl K or /", description: "Search or Run a Command" },
      { keys: "Z or Ctrl Z", description: "Undo" },
      { keys: "?", description: "Show These Shortcuts" },
      { keys: "M", description: "More for This List" },
      { keys: "V", description: "Display of This List" },
      { keys: ".", description: "Menu of What Is Selected" },
      { keys: "Ctrl Enter", description: "Save a Box of Text" },
      { keys: "Esc", description: "Close, or Clear the Selection" },
    ],
  },
  {
    title: "New Task",
    shortcuts: [
      { keys: "Tab", description: "Description, Then Sub-Tasks" },
      { keys: "Enter", description: "Add the Task" },
      { keys: "Ctrl Enter", description: "Add It, and Stay Open" },
      { keys: "Alt ↑ / ↓", description: "Move a Sub-Task Up or Down" },
    ],
  },
  {
    title: "Description",
    shortcuts: [
      { keys: "Enter", description: "Go On with a List" },
      { keys: "Tab or Shift Tab", description: "Move a List Item In or Out" },
      { keys: "Ctrl B", description: "Bold" },
      { keys: "Ctrl I", description: "Italic" },
      { keys: "Ctrl Shift P", description: "Preview, or Write Again" },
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
    title: "Manage",
    shortcuts: [
      { keys: "J / K or ↓ / ↑", description: "Next or Previous Row" },
      { keys: "Enter", description: "Open It" },
      { keys: "X or Space", description: "Select It, or Several" },
      { keys: "F", description: "Favorite" },
      { keys: "E or F2", description: "Rename" },
      { keys: "Ctrl ↑ / ↓", description: "Move It Up or Down" },
      { keys: ".", description: "Everything Else" },
      { keys: "Delete", description: "Delete What Is Selected" },
    ],
  },
  {
    title: "Tasks",
    shortcuts: [
      { keys: "J / K or ↓ / ↑", description: "Next or Previous Task" },
      { keys: "Enter", description: "Open the Task, Then Go to Its Fields" },
      { keys: "X or Shift Click", description: "Select a Task, or Several" },
      { keys: "C", description: "Complete the Selected Tasks" },
      { keys: "Delete", description: "Delete the Selected Tasks" },
      { keys: "Ctrl ↑ / ↓", description: "Move the Task Up or Down" },
      { keys: "Ctrl → / ←", description: "Make a Sub-Task, or Lift It Out" },
    ],
  },
  {
    title: "Task Details",
    shortcuts: [
      { keys: "J / K or ↓ / ↑", description: "Next or Previous Field" },
      { keys: "Enter", description: "Edit the Field" },
      { keys: "Esc", description: "Stop Editing, Then Back to the List" },
      { keys: "E", description: "Edit the Title" },
      { keys: "T", description: "Edit as Text" },
      { keys: "P", description: "Project" },
      { keys: "S", description: "Section" },
      { keys: "1 – 4", description: "Priority" },
      { keys: "A", description: "Assignee" },
      { keys: "L", description: "Labels" },
      { keys: "D", description: "Date, Time, and Repeat" },
      { keys: "Shift D", description: "Deadline" },
      { keys: "R", description: "Reminders" },
    ],
  },
];

/** The keys for what a shortcut is described as, the first where there are several; null for none. */
export function keysFor(description: string): string | null {
  const found = SHORTCUT_GROUPS.flatMap(({ shortcuts }) => shortcuts).find(
    (shortcut) => shortcut.description === description,
  );
  return found?.keys.split(" or ")[0] ?? null;
}

const SINGLE: ReadonlyMap<string, ShortcutAction> = new Map([
  ["n", "addTask"],
  ["q", "addTask"],
  ["/", "palette"],
  ["j", "next"],
  ["ArrowDown", "next"],
  ["k", "previous"],
  ["ArrowUp", "previous"],
  ["Enter", "open"],
  ["e", "editTitle"],
  ["c", "complete"],
  ["x", "mark"],
  ["Delete", "delete"],
  ["Backspace", "delete"],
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
  ["z", "undo"],
  ["?", "help"],
  ["Escape", "close"],
]);

const AFTER_G: ReadonlyMap<string, ShortcutAction> = new Map([
  ["i", "goInbox"],
  ["t", "goToday"],
  ["u", "goUpcoming"],
  ["e", "goEverything"],
  ["m", "goManage"],
  // What Manage was called before
  ["b", "goManage"],
  ["n", "notifications"],
]);

/** The arrows belong to Ctrl, since Alt with one is how a browser goes back and forward. */
const WITH_CTRL: ReadonlyMap<string, ShortcutAction> = new Map([
  ["k", "palette"],
  ["z", "undo"],
  ["arrowup", "moveUp"],
  ["arrowdown", "moveDown"],
  ["arrowright", "indent"],
  ["arrowleft", "outdent"],
]);

/** A key press, reduced to what the map needs. */
export interface KeyPress {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
}

/** The action for a key press; `afterG` is true when the previous key was a lone `g`. */
export function actionFor(
  press: KeyPress,
  afterG: boolean,
): ShortcutAction | null {
  if (press.alt) {
    return null;
  }
  if (press.ctrl) {
    return WITH_CTRL.get(press.key.toLowerCase()) ?? null;
  }
  return (afterG ? AFTER_G : SINGLE).get(press.key) ?? null;
}
