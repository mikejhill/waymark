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
  | "addBelow"
  | "speak"
  | "palette"
  | "next"
  | "previous"
  | "pageDown"
  | "pageUp"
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
  | "redo"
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

/** A key press, reduced to what the map needs. */
export interface KeyPress {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
}

/** The key that redoes: the one that the system's own programs have for it. */
export class RedoKey {
  /** What is pressed with Ctrl, or Command: a capital is with Shift. */
  static key(): string {
    return RedoKey.#isMac() ? "Z" : "y";
  }

  /** How it is written. */
  static label(): string {
    return RedoKey.#isMac() ? "Cmd Shift Z" : "Ctrl Y";
  }

  /** Whether this is a Mac, or an iPad with a keyboard, where browsers open the history with Y. */
  static #isMac(): boolean {
    return /^(?:Mac|iP)/.test(globalThis.navigator.platform);
  }
}

/** What each key does. */
export class Shortcuts {
  static readonly #single: ReadonlyMap<string, ShortcutAction> = new Map([
    ["q", "addTask"],
    ["Q", "addSubTask"],
    ["n", "addBelow"],
    ["S", "speak"],
    ["/", "palette"],
    ["ArrowDown", "next"],
    ["ArrowUp", "previous"],
    ["PageDown", "pageDown"],
    ["PageUp", "pageUp"],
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

  /** The action for a key press; `afterG` is true when the previous key was a lone `g`. */
  static actionFor(press: KeyPress, afterG: boolean): ShortcutAction | null {
    if (press.alt) {
      return null;
    }
    if (press.ctrl) {
      const { key } = press;
      if (key === RedoKey.key()) {
        return "redo";
      }
      // With Shift, Z never undoes: where it does not redo, it is no key at all.
      return key === "Z"
        ? null
        : (Shortcuts.#withCtrl.get(key.toLowerCase()) ?? null);
    }
    return (
      (afterG ? Shortcuts.#afterG : Shortcuts.#single).get(press.key) ?? null
    );
  }
}
