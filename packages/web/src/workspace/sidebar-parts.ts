/** @file The parts of the sidebar: which of them it shows, and which are folded away, for the account. */

import type { ActionContext, Command, WorkspaceState } from "@waymark/sync";

import { setSetting } from "./settings.js";

/** A part of the sidebar under a heading of its own. */
export type SidebarPart =
  "favorites" | "projects" | "labels" | "filters" | "library";

/** What is folded until someone chooses: places to look back, which are seldom needed. */
const FOLDED_AT_FIRST: readonly string[] = ["library"];

/** What the sidebar shows until someone chooses; the Manage page has everything. */
const SHOWN_AT_FIRST: readonly SidebarPart[] = ["projects", "filters"];

/** The parts the sidebar shows. Until someone chooses, filters come with the first filter. */
export function shownParts(state: WorkspaceState): ReadonlySet<string> {
  const saved = state.setting.get("sidebar");
  if (saved?.deletedAt === null) {
    return new Set(saved.value.split(",").filter((part) => part !== ""));
  }
  const hasFilters = [...state.view.values()].some(
    (view) => view.deletedAt === null && (view.teamId ?? null) === null,
  );
  return new Set(
    SHOWN_AT_FIRST.filter((part) => part !== "filters" || hasFilters),
  );
}

/** Commands showing a part in the sidebar, or leaving it to the Manage page. */
export function showPart(
  context: ActionContext,
  part: SidebarPart,
  shown: boolean,
): Command[] {
  // The first choice is about this part alone, so filters still come with the first filter.
  const parts = new Set<string>(
    context.state.setting.get("sidebar")?.deletedAt === null
      ? shownParts(context.state)
      : SHOWN_AT_FIRST,
  );
  if (shown) {
    parts.add(part);
  } else {
    parts.delete(part);
  }
  return [
    ...setSetting(
      context,
      "sidebar",
      [...parts].filter((each) => each !== "").join(","),
    ),
    // Asking for it means seeing what is in it.
    ...(shown ? foldPart(context, part, false) : []),
  ];
}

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
