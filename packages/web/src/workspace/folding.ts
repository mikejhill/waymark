/** @file What a reader has folded away in a list: groups under their headings, and sub-tasks under their task. */

import {
  EntityActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { Routes } from "./routes.ts";
import { SettingActions } from "./settings.ts";
import { SidebarParts } from "./sidebar-parts.ts";
import {
  Views,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
  type ViewRef,
} from "./views.ts";

/** Where it is kept that a group is folded: with its section or project, or by its name in a view. */
type FoldPlace = NonNullable<TaskGroup["fold"]>["place"];

/** What is folded, and what that hides. */
export class Folds {
  /** The longest that the setting for groups by name may become; the server takes 8192. */
  static readonly longest = 8000;
  /** What stands between a view and a group, in a name that the setting keeps. */
  static readonly between = encodeURIComponent("|");

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The name a view keeps its folded groups under, or null for a search, which keeps nothing. */
  static keyOf(viewKey: string | null, ref: ViewRef): string | null {
    return viewKey ?? (Views.isRecord(ref) ? Routes.hashOf(ref) : null);
  }

  /**
   * A view as a list shows it: folded groups are marked, what is under folded projects and tasks is
   * left out, and each heading counts all that is under it. The key is what {@link FoldActions} folds the view under.
   */
  hide(view: ResolvedView, key: string | null): ResolvedView {
    const named = new SidebarParts(this.#state).folded();
    const isFolded = ({ kind, id, opened }: FoldPlace): boolean =>
      kind === "named"
        ? named.has(id) !== (opened === true)
        : this.#state[kind].get(id)?.collapsed === true;
    const inside = new Map<string, number>();
    for (const group of view.groups.filter(
      ({ within }) => within !== undefined,
    )) {
      const project = group.within ?? "";
      inside.set(project, (inside.get(project) ?? 0) + Views.topCount(group));
    }
    const groups = view.groups.map((group): TaskGroup => {
      const place = Folds.#placeOf(group, view.groups, key);
      return {
        ...group,
        nodes: Folds.#withoutFolded(group.nodes),
        count: Views.topCount(group) + (inside.get(group.key) ?? 0),
        ...(place === null ? {} : { fold: { place, folded: isFolded(place) } }),
      };
    });
    const folded = new Set(
      groups
        .filter((group) => group.fold?.folded === true)
        .map((group) => group.key),
    );
    return {
      ...view,
      groups: groups.filter(({ within }) => !folded.has(within ?? "")),
    };
  }

  /** Where it is kept that a group is folded; null when it cannot be. */
  static #placeOf(
    group: TaskGroup,
    groups: readonly TaskGroup[],
    view: string | null,
  ): FoldPlace | null {
    if (group.sectionId !== null) {
      return { kind: "section", id: group.sectionId };
    }
    if (group.projectId !== undefined) {
      return { kind: "project", id: group.projectId };
    }
    if (view === null || Views.headingOf(group, groups) === null) {
      return null;
    }
    const name = `${view}|${group.key}`;
    return group.foldedAtFirst === true
      ? { kind: "named", id: encodeURIComponent(`${name}|open`), opened: true }
      : { kind: "named", id: encodeURIComponent(name) };
  }

  /** The nodes of a tree without what is under folded tasks. */
  static #withoutFolded(nodes: readonly TaskNode[]): TaskNode[] {
    // How deep the folded task is that the nodes being passed over are under.
    let under = Number.POSITIVE_INFINITY;
    return nodes.filter(({ task, depth, isParent }) => {
      if (depth > under) {
        return false;
      }
      under =
        isParent === true && task.collapsed ? depth : Number.POSITIVE_INFINITY;
      return true;
    });
  }
}

/** Folds and unfolds. */
export class FoldActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands folding a group away or showing it again, for the reader alone; none when it already is. */
  foldGroup({ fold }: TaskGroup, folded: boolean): Command[] {
    if (fold === undefined || fold.folded === folded) {
      return [];
    }
    const { kind, id, opened } = fold.place;
    return kind === "named"
      ? this.#keepName(id, folded !== (opened === true))
      : [
          new EntityActions(this.#context).update({
            kind,
            id,
            changes: { collapsed: folded },
          }),
        ];
  }

  /** Commands folding a task's sub-tasks away or showing them again, for the reader alone. */
  foldTask(taskId: string, folded: boolean): Command[] {
    const task = this.#context.state.task.get(taskId);
    return task === undefined || task.collapsed === folded
      ? []
      : [
          new EntityActions(this.#context).update({
            kind: "task",
            id: taskId,
            changes: { collapsed: folded },
          }),
        ];
  }

  /** Commands keeping the name of a group that is not as it is at first, or forgetting it; the oldest go when there are too many, as of days gone by. */
  #keepName(id: string, keep: boolean): Command[] {
    const kept = [...new SidebarParts(this.#context.state).folded()].filter(
      (each) => each !== id && each !== "",
    );
    const names = keep ? [...kept, id] : kept;
    while (names.join(",").length > Folds.longest) {
      const oldest = names.findIndex((each) => each.includes(Folds.between));
      if (oldest === -1) {
        break;
      }
      names.splice(oldest, 1);
    }
    return new SettingActions(this.#context).set("folded", names.join(","));
  }
}
