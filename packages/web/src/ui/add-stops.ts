/** @file The lines for adding tasks, as stops for the keys: first the line is highlighted, then Enter types in it. */

/** Finds the add line the keys are at, and goes to one. */
export class AddStops {
  /** The key of the view's own line, which no group has. */
  static readonly own = "";
  /** Where a line says which group it adds to. */
  static readonly selector = "[data-add-stop]";
  /** The title of a new task in a line, without those of its sub-tasks. */
  static readonly #title =
    ".add-line > .capture > .capture-field > .capture-text > .capture-input";

  /** The key of the line that is highlighted, or typed in; null when the keys are elsewhere. */
  static around(): string | null {
    return AddStops.#here()?.dataset["addStop"] ?? null;
  }

  /** Whether something in a line has the focus, and not the line itself. */
  static isInside(): boolean {
    const here = AddStops.#here();
    return here !== null && here !== document.activeElement;
  }

  /** Highlight a line. */
  static land(key: string): void {
    AddStops.#landOn(AddStops.#find(key));
  }

  /** Highlight the line the focus is in. */
  static stepOut(): void {
    AddStops.#landOn(AddStops.#here());
  }

  /** Type in the highlighted line; returns whether one is. */
  static enter(): boolean {
    const here = AddStops.#here();
    if (here === null) {
      return false;
    }
    const line = here.querySelector<HTMLElement>(AddStops.#title);
    if (line === null) {
      here.querySelector<HTMLElement>(".add-button")?.click();
    } else {
      line.focus();
    }
    return true;
  }

  /** Whether an arrow key leaves a line in which nothing is typed. */
  static isLeftBy(event: KeyboardEvent): boolean {
    const { target, key } = event;
    const isPlain = !["Control", "Meta", "Alt", "Shift"].some((held) =>
      event.getModifierState(held),
    );
    return (
      (key === "ArrowUp" || key === "ArrowDown") &&
      isPlain &&
      !event.isComposing &&
      target instanceof HTMLTextAreaElement &&
      target.matches(AddStops.#title) &&
      target.value === "" &&
      // A description or sub-tasks show once there is something to add.
      (target.form?.querySelector("textarea:not(.capture-input)") ?? null) ===
        null
    );
  }

  /** The line that has the focus, itself or in it. */
  static #here(): HTMLElement | null {
    return (
      document.activeElement?.closest<HTMLElement>(AddStops.selector) ?? null
    );
  }

  /** The line of a group. */
  static #find(key: string): HTMLElement | null {
    return document.querySelector(`[data-add-stop="${CSS.escape(key)}"]`);
  }

  /** Give a line the focus, in sight. */
  static #landOn(line: HTMLElement | null): void {
    line?.focus({ preventScroll: true });
    line?.scrollIntoView({ block: "nearest" });
  }
}
