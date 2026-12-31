/** @file What the keys do with a section whose heading has the focus (P5). */

import { flushSync } from "react-dom";

import { SectionActions, ViewContents } from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { Headings } from "./headings.ts";
import { Reach } from "./reach.ts";

/** Renames, moves, and deletes a section with the keys; nothing where the reader may not change it. */
export class SectionKeys {
  readonly #controller: Controller;

  constructor(controller: Controller) {
    this.#controller = controller;
  }

  /** Begin to rename a section. */
  rename(id: string): void {
    if (this.#changeable(id) === null) {
      return;
    }
    const heading = Headings.find(id);
    const name = heading?.querySelector<HTMLElement>(".heading-name");
    if (name === null) {
      // In a table the name is only text; the menu has a field for it, which comes first.
      flushSync(() => {
        Reach.askForMenu(heading);
      });
      document.querySelector<HTMLElement>(".context-menu .menu-item")?.click();
    } else {
      name?.click();
    }
  }

  /** Move a section by one place. */
  move(id: string, step: -1 | 1): void {
    const name = this.#changeable(id);
    if (name === null) {
      return;
    }
    // Drawn at once, as the heading can lose the focus when it moves.
    flushSync(() => {
      this.#controller.run(
        new SectionActions(this.#controller.context()).move(id, step),
        `Moved ${name}`,
        { silent: true },
      );
    });
    Headings.land(id);
  }

  /** Ask whether to delete a section, in its menu. */
  remove(id: string): void {
    if (this.#changeable(id) === null) {
      return;
    }
    Reach.askToDelete(Headings.find(id));
  }

  /** The section's name, or null for one the reader may not change. */
  #changeable(id: string): string | null {
    const { state } = this.#controller.context();
    const section = state.section.get(id);
    return section !== undefined &&
      new ViewContents(state).areTakenBy(section.projectId)
      ? section.name
      : null;
  }
}
