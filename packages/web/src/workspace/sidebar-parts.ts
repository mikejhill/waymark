/** @file The parts of the sidebar: which of them it shows, and which are folded away, for the account. */

import type { ActionContext, Command, WorkspaceState } from "@waymark/sync";

import { SettingActions } from "./settings.ts";

/** A part of the sidebar under a heading of its own. */
export type SidebarPart =
  "favorites" | "projects" | "labels" | "filters" | "library";

/** Which parts of the sidebar are there, and open. */
export class SidebarParts {
  /** What is folded until someone chooses: places to look back, which are seldom needed. */
  static readonly #foldedAtFirst: readonly string[] = ["library"];
  /** What the sidebar shows until someone chooses; the Manage page has everything. */
  static readonly shownAtFirst: readonly SidebarPart[] = [
    "projects",
    "filters",
  ];

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The parts the sidebar shows. Until someone chooses, filters come with the first filter. */
  shown(): ReadonlySet<string> {
    const saved = this.#state.setting.get("sidebar");
    if (saved?.deletedAt === null) {
      return new Set(saved.value.split(",").filter((part) => part !== ""));
    }
    const hasFilters = [...this.#state.view.values()].some(
      (view) => view.deletedAt === null && (view.teamId ?? null) === null,
    );
    return new Set(
      SidebarParts.shownAtFirst.filter(
        (part) => part !== "filters" || hasFilters,
      ),
    );
  }

  /** The parts that are folded away. */
  folded(): ReadonlySet<string> {
    const saved = this.#state.setting.get("folded");
    return new Set(
      saved?.deletedAt === null
        ? saved.value.split(",")
        : SidebarParts.#foldedAtFirst,
    );
  }
}

/** Shows, hides, and folds parts of the sidebar. */
export class SidebarActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands showing a part in the sidebar, or leaving it to the Manage page. */
  show(part: SidebarPart, shown: boolean): Command[] {
    // The first choice is about this part alone, so filters still come with the first filter.
    const parts = new Set<string>(
      this.#context.state.setting.get("sidebar")?.deletedAt === null
        ? new SidebarParts(this.#context.state).shown()
        : SidebarParts.shownAtFirst,
    );
    if (shown) {
      parts.add(part);
    } else {
      parts.delete(part);
    }
    return [
      ...new SettingActions(this.#context).set(
        "sidebar",
        [...parts].filter((each) => each !== "").join(","),
      ),
      // Asking for it means seeing what is in it.
      ...(shown ? this.fold(part, false) : []),
    ];
  }

  /** Commands folding a part of the sidebar away, or showing it again; none when it already is. */
  fold(part: SidebarPart, folded: boolean): Command[] {
    const parts = new Set(new SidebarParts(this.#context.state).folded());
    if (parts.has(part) === folded) {
      return [];
    }
    if (folded) {
      parts.add(part);
    } else {
      parts.delete(part);
    }
    return new SettingActions(this.#context).set(
      "folded",
      [...parts].filter((each) => each !== "").join(","),
    );
  }
}
