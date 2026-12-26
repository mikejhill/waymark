/** @file The keys on the Manage page. */

import type { KeyboardEvent } from "react";

import type { ManagedPlace, PlaceChange } from "../workspace/index.ts";

/** What a row can ask of the page. */
export interface RowActions {
  readonly toggle: (place: ManagedPlace) => void;
  readonly change: (
    places: readonly ManagedPlace[],
    change: PlaceChange,
  ) => void;
  readonly rename: (place: ManagedPlace | null) => void;
  readonly move: (place: ManagedPlace, step: -1 | 1) => void;
}

/** What a key is asked about: the row that has the focus, and what is selected. */
export interface RowKey {
  readonly row: HTMLElement;
  readonly place: ManagedPlace;
  readonly chosen: readonly ManagedPlace[];
  readonly actions: RowActions;
}

/** Moves through the rows of the Manage page with the keys, and works on them. */
export class ManagedRows {
  /** What each key does to the row that has the focus. */
  static readonly #keys: ReadonlyMap<string, (at: RowKey) => void> = new Map([
    ["ArrowDown", ({ row }) => ManagedRows.#goBy(row, 1)],
    ["j", ({ row }) => ManagedRows.#goBy(row, 1)],
    ["ArrowUp", ({ row }) => ManagedRows.#goBy(row, -1)],
    ["k", ({ row }) => ManagedRows.#goBy(row, -1)],
    [
      "Ctrl ArrowDown",
      ({ place, actions }) => {
        actions.move(place, 1);
      },
    ],
    [
      "Ctrl ArrowUp",
      ({ place, actions }) => {
        actions.move(place, -1);
      },
    ],
    [
      "x",
      ({ place, actions }) => {
        actions.toggle(place);
      },
    ],
    [
      "f",
      ({ place, actions }) => {
        actions.change([place], place.favorite ? "unfavorite" : "favorite");
      },
    ],
    [
      "e",
      ({ place, actions }) => {
        actions.rename(place);
      },
    ],
    [
      "F2",
      ({ place, actions }) => {
        actions.rename(place);
      },
    ],
    [
      ".",
      ({ row }) => {
        ManagedRows.openMenuOf(row);
      },
    ],
    [
      "Delete",
      (item) => {
        ManagedRows.#removeAll(item);
      },
    ],
    [
      "Backspace",
      (item) => {
        ManagedRows.#removeAll(item);
      },
    ],
  ] satisfies [string, (at: RowKey) => void][]);

  /** The link of a place in the list. */
  static linkOf(key: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      `.manage-row[data-key="${CSS.escape(key)}"] > a`,
    );
  }

  /** Open the menu of a row, as a right click on its name does. */
  static openMenuOf(row: Element | null, at?: DOMRect): void {
    row?.querySelector(":scope > a")?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: at?.right ?? 0,
        clientY: at?.bottom ?? 0,
      }),
    );
  }

  /** What a key press does in the list; undefined when it is not for the list. */
  static keyWork(event: KeyboardEvent): ((at: RowKey) => void) | undefined {
    if (event.altKey || event.metaKey) {
      return undefined;
    }
    // On the boxes and buttons of a row, Space presses them.
    if (event.key === " " && event.target instanceof HTMLAnchorElement) {
      return ManagedRows.#keys.get("x");
    }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    return ManagedRows.#keys.get(event.ctrlKey ? `Ctrl ${key}` : key);
  }

  /** Go to the row some steps away from one; returns false when there is none. */
  static #goBy(row: Element, step: number): boolean {
    const links = [
      ...document.querySelectorAll<HTMLElement>(".manage-row > a"),
    ];
    const at = links.findIndex((link) => link.parentElement === row);
    const to = links[at + step];
    to?.focus();
    return to !== undefined;
  }

  /** Delete what is selected, or the row itself when nothing is. */
  static #removeAll({ place, chosen, actions }: RowKey): void {
    actions.change(chosen.length === 0 ? [place] : chosen, "delete");
  }
}
