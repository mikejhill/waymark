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
  /** Whether that began with Back or Forward, so that the page still has to look where it is then. */
  static #isTraveling = false;
  /** What waits until it is there. */
  static readonly #waiting: (() => void)[] = [];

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
    BackEntries.whenBack(() => {
      if (BackEntries.#open.has(opening)) {
        BackEntries.#enter(opening);
      }
    });
    return () => {
      BackEntries.#open.delete(opening);
      // What closed it may go to another page or open a task, which has an entry of its own by then.
      setTimeout(() => {
        if (!BackEntries.#isReturning && BackEntries.#current() === opening) {
          BackEntries.back();
        }
      });
    };
  }

  /**
   * Make an entry once the browser is back from any that is done with: an entry made on the way
   * would be the one that is left, and one made over it would leave a stop where nothing happens.
   */
  static whenBack(work: () => void): void {
    if (BackEntries.#isAway()) {
      BackEntries.#waiting.push(work);
    } else {
      work();
    }
  }

  /** Leave the entry of something that was open when the page was loaded again, as it is not open now. */
  static start(): void {
    if (!BackEntries.#isReturning) {
      BackEntries.#passOver();
    }
  }

  /** Go back over the current entry, as what it was made for was closed; nothing else is closed by it. */
  static back(): void {
    BackEntries.#isReturning = true;
    window.history.back();
  }

  /**
   * After Back or Forward: close what was open over the entry that is left, and pass over an entry
   * whose opening is long closed.
   * @returns Whether that is all there was to it, so that nothing else is to be closed yet.
   */
  static pop(): boolean {
    const at = BackEntries.#current();
    if (BackEntries.#isReturning) {
      BackEntries.#isReturning = false;
      const isTraveling = BackEntries.#isTraveling;
      // One of them can start another way back, which the rest then waits for.
      for (const work of BackEntries.#waiting.splice(0)) {
        BackEntries.whenBack(work);
      }
      const isOver = BackEntries.#isAway();
      BackEntries.#isTraveling = isOver && isTraveling;
      return isOver || !isTraveling;
    }
    const later = [...BackEntries.#open].filter(
      ([opening]) => at === null || opening > at,
    );
    for (const [opening, close] of later) {
      BackEntries.#open.delete(opening);
      close();
    }
    BackEntries.#isTraveling = BackEntries.#passOver();
    return BackEntries.#isTraveling || later.length > 0;
  }

  /**
   * Go to another page from what is open over this one. The page takes the entry's place, so that
   * Back and Forward go from page to page.
   * @returns Whether it was made for something that opened; if not, the page needs an entry of its own.
   */
  static leaveFor(hash: string): boolean {
    if (
      BackEntries.#isReturning ||
      BackEntries.#current() === null ||
      // To the page that is there already: closing what is over it is all there is to do.
      hash === window.location.hash
    ) {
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

  /** Whether the browser is on its way back, or has to go now. */
  static #isAway(): boolean {
    return BackEntries.#isReturning || BackEntries.#passOver();
  }

  /** Go on back if the current entry is that of something closed; returns whether it is. */
  static #passOver(): boolean {
    const at = BackEntries.#current();
    const isDone = at !== null && !BackEntries.#open.has(at);
    if (isDone) {
      BackEntries.back();
    }
    return isDone;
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
