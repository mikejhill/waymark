/** @file What a reader has folded away in a list: groups under their headings, and sub-tasks under their task. */

import {
  EntityActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { hashOf } from "./routes.ts";
import { setSetting } from "./settings.ts";
import { foldedParts } from "./sidebar-parts.ts";
import {
  headingOf,
  isRecord,
  topCount,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
  type ViewRef,
} from "./views.ts";

/** Where it is kept that a group is folded: with its section or project, or by its name in a view. */
type FoldPlace = NonNullable<TaskGroup["fold"]>["place"];

/** The longest that the setting for groups by name may become; the server takes 8192. */
const LONGEST = 8000;

/** What stands between a view and a group, in a name that the setting keeps. */
const BETWEEN = encodeURIComponent("|");

/** The name a view keeps its folded groups under, or null for a search, which keeps nothing. */
export function foldKey(viewKey: string | null, ref: ViewRef): string | null {
  return viewKey ?? (isRecord(ref) ? hashOf(ref) : null);
}

/** Where it is kept that a group is folded; null when it cannot be. */
function placeOf(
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
  return view === null || headingOf(group, groups) === null
    ? null
    : { kind: "named", id: encodeURIComponent(`${view}|${group.key}`) };
}

/** The nodes of a tree without what is under folded tasks. */
function withoutFolded(nodes: readonly TaskNode[]): TaskNode[] {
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

/**
 * A view as a list shows it: folded groups are marked, what is under folded projects and tasks is
 * left out, and each heading counts all that is under it.
 * @param key - What {@link foldKey} gives for the view.
 */
export function foldAway(
  view: ResolvedView,
  state: WorkspaceState,
  key: string | null,
): ResolvedView {
  const named = foldedParts(state);
  const isFolded = ({ kind, id }: FoldPlace): boolean =>
    kind === "named" ? named.has(id) : state[kind].get(id)?.collapsed === true;
  const inside = new Map<string, number>();
  for (const group of view.groups.filter(
    ({ within }) => within !== undefined,
  )) {
    const project = group.within ?? "";
    inside.set(project, (inside.get(project) ?? 0) + topCount(group));
  }
  const groups = view.groups.map((group): TaskGroup => {
    const place = placeOf(group, view.groups, key);
    return {
      ...group,
      nodes: withoutFolded(group.nodes),
      count: topCount(group) + (inside.get(group.key) ?? 0),
      ...(place === null ? {} : { fold: { place, folded: isFolded(place) } }),
    };
  });
  const folded = new Set(
    groups.filter((group) => group.fold?.folded).map((group) => group.key),
  );
  return {
    ...view,
    groups: groups.filter(({ within }) => !folded.has(within ?? "")),
  };
}

/** Commands folding a group away or showing it again, for the reader alone; none when it already is. */
export function foldGroup(
  context: ActionContext,
  { fold }: TaskGroup,
  folded: boolean,
): Command[] {
  if (fold === undefined || fold.folded === folded) {
    return [];
  }
  const { kind, id } = fold.place;
  return kind === "named"
    ? nameFolded(context, id, folded)
    : [
        new EntityActions(context).update({
          kind,
          id,
          changes: { collapsed: folded },
        }),
      ];
}

/** Commands keeping the name of a folded group; the oldest go when there are too many, as of days gone by. */
function nameFolded(
  context: ActionContext,
  id: string,
  folded: boolean,
): Command[] {
  const kept = [...foldedParts(context.state)].filter(
    (each) => each !== id && each !== "",
  );
  const names = folded ? [...kept, id] : kept;
  while (names.join(",").length > LONGEST) {
    const oldest = names.findIndex((each) => each.includes(BETWEEN));
    if (oldest === -1) {
      break;
    }
    names.splice(oldest, 1);
  }
  return setSetting(context, "folded", names.join(","));
}

/** Commands folding a task's sub-tasks away or showing them again, for the reader alone. */
export function foldTask(
  context: ActionContext,
  taskId: string,
  folded: boolean,
): Command[] {
  const task = context.state.task.get(taskId);
  return task === undefined || task.collapsed === folded
    ? []
    : [
        new EntityActions(context).update({
          kind: "task",
          id: taskId,
          changes: { collapsed: folded },
        }),
      ];
}
