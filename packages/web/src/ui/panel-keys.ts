/**
 * @file The keys in an open task: up and down go from field to field, Enter edits one, and Escape
 * steps back out: from editing to the fields, and from the fields to the list, which closes the task (P5).
 */

import type { KeyboardEvent } from "react";

import { FocusReturns } from "./focus-returns.ts";

/** The keys in an open task. */
export class PanelKeys {
  /** What the keys stop at: the button of each field, and what is around a box of text. */
  static readonly #stops =
    "[data-stop], .prop-value > .menu > button, .prop-value > button.value, .task-body, .add-button";
  /** Controls that keys are typed into. */
  static readonly #typed =
    "textarea, select, input:not([type=checkbox], [type=radio], [type=file])";
  static readonly #steps: ReadonlyMap<string, 1 | -1> = new Map([
    ["ArrowDown", 1],
    ["ArrowUp", -1],
  ]);

  /** Go into an open task, to its first field. */
  static enter(): boolean {
    const panel = document.querySelector<HTMLElement>(".panel");
    const first = panel === null ? undefined : PanelKeys.#stopsOf(panel)[0];
    PanelKeys.#land(first);
    return first !== undefined;
  }

  /**
   * Handle a key pressed in the panel, after the control it was pressed in.
   * @param event - The key.
   * @param toList - Close the task, and give the keys back to the list.
   */
  static handle(event: KeyboardEvent<HTMLElement>, toList: () => void): void {
    const { target } = event;
    if (!(target instanceof HTMLElement) || event.nativeEvent.isComposing) {
      return;
    }
    if (target.matches(PanelKeys.#typed)) {
      PanelKeys.#onTypedKey(event, target);
    } else if (
      // What a menu took, which may have closed it since.
      !event.nativeEvent.defaultPrevented &&
      target.closest(".menu-card") === null &&
      !(event.ctrlKey || event.metaKey || event.altKey)
    ) {
      PanelKeys.#onFieldKey(event, target, toList);
    }
  }

  /** The stops of a panel, in order; without what stands inside another one. */
  static #stopsOf(panel: HTMLElement): HTMLElement[] {
    return [...panel.querySelectorAll<HTMLElement>(PanelKeys.#stops)].filter(
      (stop) => (stop.parentElement?.closest("[data-stop]") ?? null) === null,
    );
  }

  /** Go to a stop. */
  static #land(stop: HTMLElement | undefined): void {
    stop?.focus({ preventScroll: true });
    stop?.scrollIntoView({ block: "nearest" });
  }

  /** The stop some steps from where the focus is, which can be between two of them; the ends stay. */
  static #stopFrom(
    panel: HTMLElement,
    at: Element,
    by: 1 | -1,
  ): HTMLElement | undefined {
    const stops = PanelKeys.#stopsOf(panel);
    const here = stops.findIndex((stop) => stop.contains(at));
    if (here !== -1) {
      return stops[Math.min(Math.max(here + by, 0), stops.length - 1)];
    }
    const isAfter = (stop: HTMLElement): boolean =>
      (at.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) !==
      0;
    return by === 1
      ? (stops.find(isAfter) ?? stops.at(-1))
      : (stops.findLast((stop) => !isAfter(stop)) ?? stops[0]);
  }

  /** Begin to edit what a stop stands around. */
  static #editIn(stop: HTMLElement): void {
    const field = stop.querySelector<HTMLElement>(
      "textarea:not([readonly]), button.edit",
    );
    if (field instanceof HTMLButtonElement) {
      field.click();
    } else {
      field?.focus();
    }
  }

  /** After a box of text is left with a key, go to the stop around it, unless the focus is somewhere by then. */
  static #landAround(panel: HTMLElement, field: Element): void {
    // A box in the card of a menu is gone with it, and the field is the button of the menu.
    const stop =
      field.closest(".menu")?.querySelector<HTMLElement>(":scope > button") ??
      field.closest<HTMLElement>("[data-stop]");
    // What the key does is drawn by then, such as a line that is gone.
    FocusReturns.soon(() => {
      PanelKeys.#land(
        stop?.isConnected === true
          ? stop
          : (panel.querySelector<HTMLElement>(".add-button") ??
              PanelKeys.#stopsOf(panel)[0]),
      );
    });
  }

  /** Handle a key pressed in a box of text, after the box itself: Escape and what saves it lead to the fields. */
  static #onTypedKey(
    event: KeyboardEvent<HTMLElement>,
    field: HTMLElement,
  ): void {
    const isEscape = event.key === "Escape";
    if (isEscape && document.activeElement === field) {
      if (event.nativeEvent.defaultPrevented) {
        // It only closed a list of names.
        return;
      }
      field.blur();
    }
    if (isEscape || event.key === "Enter") {
      event.stopPropagation();
      PanelKeys.#landAround(event.currentTarget, field);
    }
  }

  /** Handle a key pressed on a field, or on anything else that is not typed in. */
  static #onFieldKey(
    event: KeyboardEvent<HTMLElement>,
    target: HTMLElement,
    toList: () => void,
  ): void {
    const by = PanelKeys.#steps.get(event.key);
    if (event.key === "Escape") {
      toList();
    } else if (by !== undefined) {
      PanelKeys.#land(PanelKeys.#stopFrom(event.currentTarget, target, by));
    } else if (event.key === "Enter" && target.matches("[data-stop]")) {
      PanelKeys.#editIn(target);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
