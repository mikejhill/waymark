/** @file The parts of the sidebar that can be folded away, and which of them are, for the account. */

import type { ActionContext, Command, WorkspaceState } from "@waymark/sync";

import { setSetting } from "./settings.js";

/** A part of the sidebar under a heading of its own. */
export type SidebarPart =
  "favorites" | "projects" | "labels" | "filters" | "library";

/** What is folded until someone chooses: places to look back, which are seldom needed. */
const FOLDED_AT_FIRST: readonly string[] = ["library"];

/** The parts that are folded away. */
export function foldedParts(state: WorkspaceState): ReadonlySet<string> {
  const saved = state.setting.get("folded");
  return new Set(
    saved?.deletedAt === null ? saved.value.split(",") : FOLDED_AT_FIRST,
  );
}

/** Commands folding a part of the sidebar away, or showing it again; none when it already is. */
export function foldPart(
  context: ActionContext,
  part: SidebarPart,
  folded: boolean,
): Command[] {
  const parts = new Set(foldedParts(context.state));
  if (parts.has(part) === folded) {
    return [];
  }
  if (folded) {
    parts.add(part);
  } else {
    parts.delete(part);
  }
  return setSetting(
    context,
    "folded",
    [...parts].filter((each) => each !== "").join(","),
  );
}
