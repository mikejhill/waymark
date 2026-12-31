/** @file What a key press on the page is for. */

import { Shortcuts, type ShortcutAction } from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import type { Pointing } from "./Pointing.tsx";

/** Tells which key presses are shortcuts, and which are for what has the focus. */
export class KeyEvents {
  /** What a key does once however long it is held. */
  static readonly #once: ReadonlySet<ShortcutAction> = new Set([
    "delete",
    "complete",
    "focus",
    "edit",
    "open",
  ]);

  /** What a key press asks for, or null when it is for something else. */
  static actionOf(
    event: KeyboardEvent,
    afterG: boolean,
    pointing: Pointing,
  ): ShortcutAction | null {
    if (KeyEvents.#isTaken(event, pointing)) {
      return null;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const action = Shortcuts.actionFor(
      { key: KeyEvents.#keyOf(event), ctrl, alt: event.altKey },
      afterG,
    );
    // In a field or a form only Search is at hand: every other key has a meaning of its own there.
    const isFree =
      !(
        KeyEvents.#isTyping(event.target) || KeyEvents.#isInForm(event.target)
      ) ||
      (ctrl && action === "palette") ||
      (action === "palette" && !KeyEvents.#isWriting(event.target)) ||
      AddStops.isLeftBy(event);
    return isFree ? action : null;
  }

  /** Whether a key press is the first of the two that go to a place. */
  static isPrefix(event: KeyboardEvent): boolean {
    return (
      KeyEvents.#keyOf(event) === "g" &&
      !(event.ctrlKey || event.metaKey || KeyEvents.#isTyping(event.target))
    );
  }

  /** Whether a held key would do again what it does only once: to one task after another, or undoing it. */
  static isRepeated(event: KeyboardEvent, action: ShortcutAction): boolean {
    return event.repeat && KeyEvents.#once.has(action);
  }

  /** The key of a press; whether a letter is a capital is up to Shift, whatever Caps Lock says. */
  static #keyOf({ key, shiftKey }: KeyboardEvent): string {
    return /^\p{L}$/u.test(key)
      ? shiftKey
        ? key.toUpperCase()
        : key.toLowerCase()
      : key;
  }

  /** Whether a key press belongs to a text field, or to a list of choices, rather than the shortcut map. */
  static #isTyping(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest("input, textarea, select") !== null)
    );
  }

  /** Whether what has the focus takes a character, unlike a checkbox, a button, or a list of choices. */
  static #isWriting(target: EventTarget | null): boolean {
    return (
      KeyEvents.#isTyping(target) &&
      !(
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement &&
          /^(?:button|checkbox|color|file|radio|range|submit)$/.test(
            target.type,
          ))
      )
    );
  }

  /** Whether the focus is on a button of a form, such as a line being edited. */
  static #isInForm(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest("form") !== null;
  }

  /** Whether the focus is in an open menu, in a field beside a row, or on the button that opened it. */
  static #isInMenu(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
      return false;
    }
    return (
      target.closest(".row-field") !== null ||
      target.closest(".menu:has(.menu-card)") !== null
    );
  }

  /** Whether a key press is for what has the focus, or for the browser. */
  static #isTaken(event: KeyboardEvent, pointing: Pointing): boolean {
    return (
      // As a month does with the arrows.
      event.defaultPrevented ||
      // On a Mac, Command with an arrow goes back and forward.
      (event.metaKey && event.key.startsWith("Arrow")) ||
      KeyEvents.#isInMenu(event.target) ||
      KeyEvents.#pressesControl(event, pointing)
    );
  }

  /** Whether Enter is for the control that has the focus, which it presses. A task pointed at since comes before one pressed earlier. */
  static #pressesControl(event: KeyboardEvent, pointing: Pointing): boolean {
    if (event.key !== "Enter" || !(event.target instanceof Element)) {
      return false;
    }
    const inList = event.target.closest("[data-task-id]") !== null;
    return (
      event.target.closest("a, button, summary") !== null &&
      // Enter on a task's row is for the task: it edits its title.
      !event.target.matches(".task-body, .table-title") &&
      !(inList && pointing.taskId !== null)
    );
  }
}
