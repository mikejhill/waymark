/** @file Going to a field of a task with a key, as if its control had been pressed. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { flushSync } from "react-dom";

import { People, type KeyedField } from "../workspace/index.ts";

/** Takes the focus to a field, a menu, or a row, wherever it is on the page. */
export class Reach {
  /** Open a menu of the page's header; returns whether it is there. */
  static header(name: "more" | "display"): boolean {
    return Reach.#pressMenu(`.view-actions [data-menu="${name}"]`);
  }

  /** How long keys wait for the bar for selected tasks. */
  static readonly #patienceMs = 3000;

  /** Go to the first or last row of a page of places, for the keys to go on from; false when there is none. */
  static row(step: 1 | -1): boolean {
    const links = [
      ...document.querySelectorAll<HTMLElement>(".manage-row > a"),
    ];
    const link = step === 1 ? links[0] : links.at(-1);
    link?.focus();
    return link !== undefined;
  }

  /** Ask for the menu of what an element is part of, as a right click does. */
  static askForMenu(element: Element | null): void {
    element?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  }

  /** Ask whether to delete a place or section, in its menu. */
  static askToDelete(element: Element | null): void {
    flushSync(() => {
      Reach.askForMenu(element);
    });
    flushSync(() => {
      document
        .querySelector<HTMLElement>('.menu-card [data-item="delete"]')
        ?.click();
    });
  }

  /** Open the menu of the open task, where its details are. */
  static panelMenu(): void {
    Reach.#pressMenu('.panel [data-menu="task"]');
  }

  /** Open the menu of a task in the list, or of the place or section that has the focus. */
  static menu(taskId: string | null): void {
    const at =
      taskId === null
        ? document.activeElement
        : document.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
    if (at === null) {
      // Open, but not in this list, as after a search.
      Reach.panelMenu();
      return;
    }
    Reach.askForMenu(at);
  }

  /** Ask for the earlier day a task was done, in its menu; returns whether the menu has that. */
  static doneEarlier(taskId: string): boolean {
    flushSync(() => {
      Reach.menu(taskId);
    });
    if (Reach.#pressDoneEarlier()) {
      return true;
    }
    const card = document.querySelector(".menu-card:has([aria-busy])");
    if (card === null) {
      return false;
    }
    // What the menu holds is on its way.
    const arrival = new MutationObserver(() => {
      if (!card.isConnected || card.querySelector("[aria-busy]") === null) {
        arrival.disconnect();
        Reach.#pressDoneEarlier();
      }
    });
    arrival.observe(document.body, { childList: true, subtree: true });
    return true;
  }

  /** Press the item for an earlier day in the open menu; returns whether it is there. */
  static #pressDoneEarlier(): boolean {
    const item = document.querySelector<HTMLElement>(
      '.menu-card [data-item="done-earlier"]',
    );
    flushSync(() => {
      item?.click();
    });
    return item !== null;
  }

  /**
   * Go to a field: open its menu or choices, or put the caret in it.
   * @param root - A selector for what holds the field.
   * @returns Whether the field is there.
   */
  static field(root: string, field: KeyedField | "title"): boolean {
    const found = document.querySelector<HTMLElement>(
      `${root} [data-field="${field}"]`,
    );
    if (found === null) {
      return false;
    }
    found.scrollIntoView({ block: "nearest" });
    const button = found.querySelector<HTMLElement>(":scope > button");
    if (button === null) {
      found.focus();
    } else {
      Reach.#openMenu(found, button);
    }
    return true;
  }

  /**
   * Go to a field of the bar for selected tasks. The bar's file can still be on its way; what is typed
   * until then was meant for the field, and must not act on the tasks as shortcuts.
   */
  static barField(field: KeyedField): void {
    if (document.querySelector(".bulk-bar") !== null) {
      Reach.#barEdit(field);
      return;
    }
    const waiting = new AbortController();
    const { signal } = waiting;
    const stop = (): void => {
      waiting.abort();
    };
    const hold = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      event.stopImmediatePropagation();
      event.preventDefault();
      if (event.key === "Escape") {
        stop();
      }
    };
    window.addEventListener("keydown", hold, { capture: true, signal });
    // Someone who goes elsewhere types there.
    window.addEventListener("pointerdown", stop, { capture: true, signal });
    const arrival = new MutationObserver(() => {
      if (document.querySelector(".bulk-bar") !== null) {
        stop();
        Reach.#barEdit(field);
      }
    });
    signal.addEventListener("abort", () => {
      arrival.disconnect();
    });
    arrival.observe(document.body, { childList: true, subtree: true });
    setTimeout(stop, Reach.#patienceMs);
  }

  /** Go on into what an open card shows now, as soon as it is there. */
  static intoCard(inside: HTMLElement | null): void {
    const menu = inside?.closest<HTMLElement>(".menu");
    const button = menu?.querySelector<HTMLElement>(":scope > button");
    if (menu instanceof HTMLElement && button instanceof HTMLElement) {
      Reach.#enter(menu, button);
    }
  }

  /** Go to a field in the Edit menu of the bar, past its list; the others are for one task only. */
  static #barEdit(field: KeyedField): void {
    const menu = document.querySelector('.bulk-bar [data-menu="edit"]');
    const press = (selector: string): void => {
      flushSync(() => {
        menu?.querySelector<HTMLElement>(selector)?.click();
      });
    };
    if (["due", "project", "labels"].includes(field)) {
      press(':scope > button[aria-expanded="false"]');
      // It can be open at something else.
      press(".menu-back");
      press(`[data-item="${field}"]`);
    }
  }

  /** Why an open task does not have a field. */
  static whyAbsent(
    state: WorkspaceState,
    task: Task,
    field: KeyedField,
  ): string {
    if (!new People(state).mayEdit(task.projectId)) {
      return "You can view this task but not edit it.";
    }
    if (
      task.parentId !== null &&
      (field === "project" || field === "section")
    ) {
      return "A sub-task is always in the same place as its parent task.";
    }
    if (field === "section") {
      return "This project has no sections yet.";
    }
    return field === "assignee"
      ? "This project is not shared with anyone."
      : "Save or cancel what you are editing first.";
  }

  /** Open a menu and go into it, so that the next key is for its choices and not for the task. */
  static #openMenu(menu: HTMLElement, button: HTMLElement): void {
    if (button.getAttribute("aria-expanded") === "false") {
      flushSync(() => {
        button.click();
      });
    }
    if (!menu.contains(document.activeElement)) {
      Reach.#enter(menu, button);
    }
  }

  /** Go to the first choice of an open card, or wait for it at the button. */
  static #enter(menu: HTMLElement, button: HTMLElement): void {
    const first = Reach.#firstChoice(menu);
    if (first === null && Reach.#cardOf(menu) !== null) {
      Reach.#awaitChoices(menu, button);
      button.focus();
    }
    first?.focus();
  }

  /** The open card of a menu. */
  static #cardOf(menu: HTMLElement): Element | null {
    return menu.querySelector(".menu-card");
  }

  /** What a menu starts with; null while its choices are on their way. */
  static #firstChoice(menu: HTMLElement): HTMLElement | null {
    return menu.querySelector(
      ".menu-card :is(button:not(.menu-back), input, select)",
    );
  }

  /** Go on from a menu's button to its first choice once the choices are there, unless the focus has moved on. */
  static #awaitChoices(menu: HTMLElement, button: HTMLElement): void {
    const watcher = new MutationObserver(() => {
      const first = Reach.#firstChoice(menu);
      if (first !== null || Reach.#cardOf(menu) === null) {
        watcher.disconnect();
        if (document.activeElement === button) {
          first?.focus();
        }
      }
    });
    watcher.observe(menu, { childList: true, subtree: true });
  }

  /** Open a menu by its button; returns whether it is there. */
  static #pressMenu(selector: string): boolean {
    const menu = document.querySelector<HTMLElement>(selector);
    const button = menu?.querySelector<HTMLElement>(":scope > button");
    if (menu === null || button === null || button === undefined) {
      return false;
    }
    Reach.#openMenu(menu, button);
    return true;
  }
}
