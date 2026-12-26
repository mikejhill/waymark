/** @file How Waymark looks to one person: a theme and a palette, kept with the account. */

import type { ActionContext, Command, WorkspaceState } from "@waymark/sync";

import { Palettes } from "./palettes.ts";
import { SettingActions } from "./settings.ts";

/** Follow the system, or always light or dark. */
export type Theme = "system" | "light" | "dark";

/** A theme and the id of a palette. */
export interface Look {
  readonly theme: Theme;
  readonly palette: string;
}

/** The theme and the colors someone chose. */
export class Looks {
  /** How Waymark looks until someone chooses. */
  static readonly usual: Look = { theme: "system", palette: "forest" };

  /** The look as one line of text, to keep on this device for the next start. */
  static textOf({ theme, palette }: Look): string {
    return `${theme} ${palette}`;
  }

  /** The look in a line written by `lookText`. */
  static parse(text: string): Look {
    const [theme, palette] = text.split(" ");
    return Looks.#from(theme, palette);
  }

  /** Whether the account has a look of its own. */
  static isChosen(state: WorkspaceState): boolean {
    return state.setting.has("theme") || state.setting.has("palette");
  }

  /** The account's look. */
  static of(state: WorkspaceState): Look {
    const value = (id: string): string | undefined => {
      const setting = state.setting.get(id);
      return setting?.deletedAt === null ? setting.value : undefined;
    };
    return Looks.#from(value("theme"), value("palette"));
  }

  /** Commands changing the theme, the palette, or both, on every device. */
  static set(context: ActionContext, changes: Partial<Look>): Command[] {
    const { theme, palette } = changes;
    return [
      ...(theme === undefined
        ? []
        : new SettingActions(context).set("theme", theme)),
      ...(palette === undefined
        ? []
        : new SettingActions(context).set("palette", palette)),
    ];
  }

  /** A look from stored text; anything unknown falls back to the usual. */
  static #from(theme: string | undefined, palette = ""): Look {
    return {
      theme: theme === "light" || theme === "dark" ? theme : "system",
      palette: Palettes.of(palette).id,
    };
  }
}
