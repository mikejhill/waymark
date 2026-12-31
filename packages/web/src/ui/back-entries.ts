/** @file What is open over the page, in the browser's history: Back closes it and goes no further. */

import { TaskEntries } from "./task-entries.ts";

/** Keeps an entry in the browser's history for each thing that is open over the page. */
export class BackEntries {
  /** The key on a history entry that says which opening it was made for. */
  static readonly #key = "waymarkOver";
  static #count = 0;
  /** What is open now, by opening, and how to close it. */
  static readonly #open = new Map<number, () => void>();
  /** Whether the browser is still on its way back over an entry that is done with. */
  static #isReturning = false;

  /**
   * Have Back close something that has just opened.
   * @param close - Closes it; called at most once.
   * @returns To be called once it is closed in any way.
   */
  static add(close: () => void): () => void {
    BackEntries.#count += 1;
    // Reloading the page keeps its history, so a number is not used twice.
    const opening = Date.now() * 1000 + (BackEntries.#count % 1000);
    BackEntries.#open.set(opening, close);
    // An entry made on the way back would be the one that is left.
    if (!BackEntries.#isReturning) {
      BackEntries.#enter(opening);
    }
    return () => {
      BackEntries.#open.delete(opening);
      // What closed it may go to another page or open a task, which has an entry of its own by then.
      setTimeout(() => {
        if (!BackEntries.#isReturning && BackEntries.#current() === opening) {
          BackEntries.#return();
        }
      });
    };
  }

  /**
   * After Back or Forward: close what was open over the entry that is left, and pass over an entry
   * whose opening is long closed.
   * @returns Whether that is all there was to it, so that nothing else is to be closed.
   */
  static pop(): boolean {
    const at = BackEntries.#current();
    if (BackEntries.#isReturning) {
      BackEntries.#isReturning = false;
      // What was opened meanwhile has no entry yet.
      for (const opening of BackEntries.#open.keys()) {
        if (at === null || opening > at) {
          BackEntries.#enter(opening);
        }
      }
      BackEntries.#passOver();
      return true;
    }
    const later = [...BackEntries.#open].filter(
      ([opening]) => at === null || opening > at,
    );
    for (const [opening, close] of later) {
      BackEntries.#open.delete(opening);
      close();
    }
    return BackEntries.#passOver() || later.length > 0;
  }

  /**
   * Go to another page from what is open over this one. The page takes the entry's place, so that
   * Back and Forward go from page to page.
   * @returns Whether something is open; if not, the page needs an entry of its own.
   */
  static leaveFor(hash: string): boolean {
    if (!BackEntries.#open.has(BackEntries.#current() ?? 0)) {
      return false;
    }
    window.history.replaceState(null, "", hash);
    TaskEntries.see();
    return true;
  }

  /** Make the entry of something that is open. */
  static #enter(opening: number): void {
    TaskEntries.see();
    const under: unknown = window.history.state;
    window.history.pushState(
      {
        ...(typeof under === "object" ? under : {}),
        [BackEntries.#key]: opening,
      },
      "",
    );
  }

  /** Go on back if the current entry is that of something closed; returns whether it is. */
  static #passOver(): boolean {
    const at = BackEntries.#current();
    const isDone = at !== null && !BackEntries.#open.has(at);
    if (isDone) {
      BackEntries.#return();
    }
    return isDone;
  }

  /** Go back over an entry that is done with; the browser says once it is there. */
  static #return(): void {
    BackEntries.#isReturning = true;
    window.history.back();
  }

  /** The opening the current entry was made for; null for none. */
  static #current(): number | null {
    const entry: unknown = window.history.state;
    const opening: unknown =
      typeof entry === "object" && entry !== null
        ? Reflect.get(entry, BackEntries.#key)
        : null;
    return typeof opening === "number" ? opening : null;
  }
}
