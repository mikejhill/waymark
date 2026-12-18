/** @file The keyboard map: one place that lists every shortcut and what it does (P5). */

/** A named action the keyboard can trigger. */
export type ShortcutAction =
  | "addTask"
  | "palette"
  | "next"
  | "previous"
  | "open"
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
  | "undo"
  | "help"
  | "close"
  | "goInbox"
  | "goToday"
  | "goUpcoming"
  | "notifications";

/** One row of the shortcuts dialog. */
export interface Shortcut {
  readonly keys: string;
  readonly description: string;
}

/** Every shortcut, as the help dialog lists them. */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: "N", description: "Add a Task" },
  { keys: "Ctrl K or /", description: "Search or Run a Command" },
  { keys: "J / K or ↓ / ↑", description: "Next or Previous Task" },
  { keys: "Enter or E", description: "Open the Selected Task" },
  { keys: "X or Shift Click", description: "Mark a Task for Bulk Actions" },
  { keys: "C", description: "Complete the Selected or Marked Tasks" },
  { keys: "Delete", description: "Delete the Selected or Marked Tasks" },
  { keys: "1 – 4", description: "Set Priority" },
  { keys: "Alt ↑ / ↓", description: "Move the Selected Task Up or Down" },
  { keys: "Alt → / ←", description: "Make a Sub-Task, or Lift It Out" },
  { keys: "Z or Ctrl Z", description: "Undo" },
  { keys: "G then I / T / U", description: "Go to Inbox, Today, or Upcoming" },
  { keys: "G then N", description: "Show Notifications" },
  { keys: "?", description: "Show Shortcuts" },
  { keys: "Esc", description: "Close, or Clear Marks" },
];

const SINGLE: ReadonlyMap<string, ShortcutAction> = new Map([
  ["n", "addTask"],
  ["q", "addTask"],
  ["/", "palette"],
  ["j", "next"],
  ["ArrowDown", "next"],
  ["k", "previous"],
  ["ArrowUp", "previous"],
  ["Enter", "open"],
  ["e", "open"],
  ["c", "complete"],
  ["x", "mark"],
  ["Delete", "delete"],
  ["Backspace", "delete"],
  ["1", "priority1"],
  ["2", "priority2"],
  ["3", "priority3"],
  ["4", "priority4"],
  ["z", "undo"],
  ["?", "help"],
  ["Escape", "close"],
]);

const AFTER_G: ReadonlyMap<string, ShortcutAction> = new Map([
  ["i", "goInbox"],
  ["t", "goToday"],
  ["u", "goUpcoming"],
  ["n", "notifications"],
]);

const WITH_ALT: ReadonlyMap<string, ShortcutAction> = new Map([
  ["ArrowUp", "moveUp"],
  ["ArrowDown", "moveDown"],
  ["ArrowRight", "indent"],
  ["ArrowLeft", "outdent"],
]);

const WITH_CTRL: ReadonlyMap<string, ShortcutAction> = new Map([
  ["k", "palette"],
  ["z", "undo"],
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
    return press.ctrl ? null : (WITH_ALT.get(press.key) ?? null);
  }
  if (press.ctrl) {
    return WITH_CTRL.get(press.key.toLowerCase()) ?? null;
  }
  return (afterG ? AFTER_G : SINGLE).get(press.key) ?? null;
}
