/** @file Settings and display options from an archive. Those already chosen here stay. */

import type { DisplaySettings, Setting } from "@waymark/core";

import type { Archive } from "./archive.ts";
import type { NewIds } from "./new-ids.ts";
import type { WorkspaceState } from "./state.ts";

/** Finds the settings of an archive that the user has not chosen yet. */
export class ImportedSettings {
  readonly #state: WorkspaceState;
  readonly #archive: Archive;
  readonly #ids: NewIds;

  constructor(state: WorkspaceState, archive: Archive, ids: NewIds) {
    this.#state = state;
    this.#archive = archive;
    this.#ids = ids;
  }

  /** Display options for views that have none yet. */
  displays(): DisplaySettings[] {
    return this.#archive.entities.display.flatMap((display) => {
      const [kind = "", old] = display.id.split("/");
      const target =
        old === undefined ? undefined : this.#ids.renamed(kind, old);
      const id = old === undefined ? kind : `${kind}/${target ?? ""}`;
      return target === null || this.#state.display.has(id)
        ? []
        : [{ ...display, id }];
    });
  }

  /** Settings the user has not chosen yet. */
  settings(): Setting[] {
    return this.#archive.entities.setting
      .filter(
        ({ id, value, deletedAt }) =>
          deletedAt === null &&
          !this.#state.setting.has(id) &&
          // Where email goes is chosen by hand, and the first view is one of this app.
          id !== "email" &&
          // What to focus on is for one day, and names tasks that have other ids here.
          id !== "focus" &&
          (id !== "homeView" || value.startsWith("#/")),
      )
      .map((setting) =>
        setting.id === "homeView"
          ? {
              ...setting,
              value: this.#hash(setting.value),
            }
          : setting,
      );
  }

  /** A view's address, with the id at its end replaced by the new one. */
  #hash(address: string): string {
    const [start = "", name = "", old = ""] = address.split("/");
    const id = this.#ids.renamed(name, old);
    return id === null ? address : `${start}/${name}/${id}`;
  }
}
