/** @file How Waymark looks to one person: a theme and a palette, kept with the account. */

import type { ActionContext, Command, WorkspaceState } from "@waymark/sync";

import { paletteOf } from "./palettes.js";
import { setSetting } from "./settings.js";

/** Follow the system, or always light or dark. */
export type Theme = "system" | "light" | "dark";

/** A theme and the id of a palette. */
export interface Look {
  readonly theme: Theme;
  readonly palette: string;
}

/** How Waymark looks until someone chooses. */
export const USUAL_LOOK: Look = { theme: "system", palette: "forest" };

/** A look from stored text; anything unknown falls back to the usual. */
function lookFrom(theme: string | undefined, palette = ""): Look {
  return {
    theme: theme === "light" || theme === "dark" ? theme : "system",
    palette: paletteOf(palette).id,
  };
}

/** The look as one line of text, to keep on this device for the next start. */
export function lookText({ theme, palette }: Look): string {
  return `${theme} ${palette}`;
}

/** The look in a line written by `lookText`. */
export function parseLook(text: string): Look {
  const [theme, palette] = text.split(" ");
  return lookFrom(theme, palette);
}

/** Whether the account has a look of its own. */
export function hasLook(state: WorkspaceState): boolean {
  return state.setting.has("theme") || state.setting.has("palette");
}

/** The account's look. */
export function lookOf(state: WorkspaceState): Look {
  const value = (id: string): string | undefined => {
    const setting = state.setting.get(id);
    return setting?.deletedAt === null ? setting.value : undefined;
  };
  return lookFrom(value("theme"), value("palette"));
}

/** Commands changing the theme, the palette, or both, on every device. */
export function setLook(
  context: ActionContext,
  changes: Partial<Look>,
): Command[] {
  const { theme, palette } = changes;
  return [
    ...(theme === undefined ? [] : setSetting(context, "theme", theme)),
    ...(palette === undefined ? [] : setSetting(context, "palette", palette)),
  ];
}
