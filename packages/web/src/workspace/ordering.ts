/** @file The order of projects, labels, and filters, which people arrange by hand. */

import {
  OrderKeys,
  type Label,
  type Project,
  type SavedView,
} from "@waymark/core";
import {
  Lookup,
  Placing,
  MAX_PROJECT_DEPTH,
  EntityActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { mayEdit } from "./people.ts";

/** What people arrange. */
export type ArrangedKind = "project" | "label" | "view";

/** Something people arrange. */
type Arranged = Project | Label | SavedView;

/** Sort by hand-made order; two devices can give the same key, so the id decides between them. */
export function inOrder<
  T extends { readonly id: string; readonly order: string },
>(items: Iterable<T>): T[] {
  return [...items].sort(
    (a, b) =>
      OrderKeys.compare(a.order, b.order) || OrderKeys.compare(a.id, b.id),
  );
}

/** Whether a label or filter is the user's own rather than a team's. */
export function isPersonal(entity: {
  readonly teamId?: string | null | undefined;
}): boolean {
  return (entity.teamId ?? null) === null;
}

/** Whether a project is in the user's own list: not archived, not a team's, and not the Inbox. */
function isListed(project: Project): boolean {
  return (
    project.deletedAt === null &&
    project.archivedAt === null &&
    !project.isInbox &&
    isPersonal(project)
  );
}

/** The project another is listed under: none when that one is not in the list itself. */
function listedUnder(state: WorkspaceState, project: Project): string | null {
  const parent = state.project.get(project.parentId ?? "");
  return parent !== undefined && isListed(parent) ? parent.id : null;
}

/** Live, unarchived, non-Inbox projects outside teams, as a depth-first list. */
export function projectTree(
  state: WorkspaceState,
): { project: Project; depth: number }[] {
  const projects = inOrder([...state.project.values()].filter(isListed));
  const visit = (
    parentId: string | null,
    depth: number,
  ): { project: Project; depth: number }[] =>
    projects
      .filter((project) => listedUnder(state, project) === parentId)
      .flatMap((project) => [
        { project, depth },
        ...visit(project.id, depth + 1),
      ]);
  return visit(null, 0);
}

/** The user's own labels, in order. */
export function ownLabels(state: WorkspaceState): Label[] {
  return inOrder(Lookup.live(state.label).filter(isPersonal));
}

/** The user's own filters, in order. */
export function ownFilters(state: WorkspaceState): SavedView[] {
  return inOrder(Lookup.live(state.view).filter(isPersonal));
}

/** Where a project hangs; labels and filters hang nowhere. */
function shelfOf(state: WorkspaceState, item: Arranged): string {
  return "parentId" in item
    ? `${listedUnder(state, item) ?? ""}/${item.folderId ?? ""}`
    : "";
}

/** Everything listed beside an item, in order, itself among them. */
function besides(
  state: WorkspaceState,
  kind: ArrangedKind,
  item: Arranged,
): Arranged[] {
  const all: readonly Arranged[] = Lookup.live<Arranged>(state[kind]);
  return inOrder(
    all.filter(
      (other) =>
        (other.teamId ?? null) === (item.teamId ?? null) &&
        shelfOf(state, other) === shelfOf(state, item) &&
        !("isInbox" in other && (other.isInbox || other.archivedAt !== null)),
    ),
  );
}

/** Whether a project is another one or somewhere under it. */
function isUnder(
  state: WorkspaceState,
  id: string | null,
  above: string,
): boolean {
  if (id === null) {
    return false;
  }
  return (
    id === above ||
    isUnder(state, state.project.get(id)?.parentId ?? null, above)
  );
}

/** A command changing the place of something people arrange. */
function rearrange(
  context: ActionContext,
  kind: ArrangedKind,
  id: string,
  order: string,
  beside?: Arranged,
): Command {
  if (kind !== "project") {
    return new EntityActions(context).update({ kind, id, changes: { order } });
  }
  const place =
    beside !== undefined && "parentId" in beside
      ? {
          parentId: listedUnder(context.state, beside),
          ...(isPersonal(beside) ? {} : { folderId: beside.folderId ?? null }),
        }
      : {};
  return new EntityActions(context).update({
    kind,
    id,
    changes: { ...place, order },
  });
}

/** How many projects a project is under. */
function depthOf(state: WorkspaceState, id: string): number {
  const parentId = state.project.get(id)?.parentId ?? null;
  return parentId === null ? 0 : 1 + depthOf(state, parentId);
}

/** How many levels of projects are under a project. */
function heightOf(state: WorkspaceState, id: string): number {
  const under = [...state.project.values()].filter(
    (project) => project.parentId === id,
  );
  return Math.max(
    0,
    ...under.map((project) => 1 + heightOf(state, project.id)),
  );
}

/** Whether a project, with all under it, can hang where another one does. */
function hangsBeside(
  state: WorkspaceState,
  item: Project,
  other: Project,
): boolean {
  const parentId = listedUnder(state, other);
  const depth = parentId === null ? 0 : depthOf(state, parentId) + 1;
  return (
    !isUnder(state, other.id, item.id) &&
    depth + heightOf(state, item.id) <= MAX_PROJECT_DEPTH
  );
}

/** Whether something can be put beside something else: in the same team, by someone who may, and not under itself. */
function mayStandBeside(
  state: WorkspaceState,
  item: Arranged,
  other: Arranged,
): boolean {
  const teamId = item.teamId ?? null;
  return (
    teamId === (other.teamId ?? null) &&
    (teamId === null || mayEdit(state, teamId)) &&
    item.id !== other.id &&
    (!("parentId" in item) ||
      !("parentId" in other) ||
      hangsBeside(state, item, other))
  );
}

/** Where an item goes among others: its order key and what makes room, or null where it is already. */
function slotFor(
  siblings: readonly Arranged[],
  id: string,
  otherId: string,
  after: boolean,
): ReturnType<typeof Placing.keyBefore<Arranged>> | null {
  const others = siblings.filter((sibling) => sibling.id !== id);
  const at =
    others.findIndex((sibling) => sibling.id === otherId) + (after ? 1 : 0);
  return siblings.findIndex((sibling) => sibling.id === id) === at
    ? null
    : Placing.keyBefore(others, others[at]?.id ?? null);
}

/**
 * Commands putting a project, label, or filter right before or after another. A project goes
 * under the same parent as the other one. Nothing moves in or out of a team this way.
 */
export function placeBeside(
  context: ActionContext,
  kind: ArrangedKind,
  id: string,
  otherId: string,
  after: boolean,
): Command[] {
  const { state } = context;
  const item: Arranged | undefined = state[kind].get(id);
  const other: Arranged | undefined = state[kind].get(otherId);
  if (
    item === undefined ||
    other === undefined ||
    !mayStandBeside(state, item, other)
  ) {
    return [];
  }
  const slot = slotFor(besides(state, kind, other), id, otherId, after);
  return slot === null
    ? []
    : [
        ...slot.moved.map((each) =>
          rearrange(context, kind, each.item.id, each.order),
        ),
        rearrange(context, kind, id, slot.order, other),
      ];
}

/** The user's own projects that one of them can go inside: none of them itself, under it, or too deep. */
export function projectsAround(
  state: WorkspaceState,
  project: Project,
): { project: Project; depth: number }[] {
  const height = heightOf(state, project.id);
  return projectTree(state).filter(
    ({ project: other }) =>
      !isUnder(state, other.id, project.id) &&
      depthOf(state, other.id) + 1 + height <= MAX_PROJECT_DEPTH,
  );
}

/** Whether another project can be made inside a project. */
export function holdsProjects(
  state: WorkspaceState,
  project: Project,
): boolean {
  return isListed(project) && depthOf(state, project.id) < MAX_PROJECT_DEPTH;
}

/** Commands putting a project inside another, after those in it, or with null on its own at the end. */
export function placeInside(
  context: ActionContext,
  project: Project,
  parentId: string | null,
): Command[] {
  if (project.parentId === parentId) {
    return [];
  }
  const siblings = Lookup.live(context.state.project).filter(
    (other) =>
      other.parentId === parentId && isPersonal(other) && !other.isInbox,
  );
  return [
    new EntityActions(context).update({
      kind: "project",
      id: project.id,
      changes: { parentId, order: Lookup.keyAfterLast(siblings) },
    }),
  ];
}

/** Commands moving a project, label, or filter one place up or down among those beside it. */
export function placeByOne(
  context: ActionContext,
  kind: ArrangedKind,
  id: string,
  step: -1 | 1,
): Command[] {
  const item: Arranged | undefined = context.state[kind].get(id);
  if (item === undefined) {
    return [];
  }
  const siblings = besides(context.state, kind, item);
  const other =
    siblings[siblings.findIndex((sibling) => sibling.id === id) + step];
  return other === undefined
    ? []
    : placeBeside(context, kind, id, other.id, step === 1);
}
