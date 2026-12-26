/** @file The order of projects, labels, and filters, which people arrange by hand. */

import {
  Comparison,
  OrderKeys,
  type Label,
  type Project,
  type SavedView,
} from "@waymark/core";
import { Lookup, MAX_PROJECT_DEPTH, type WorkspaceState } from "@waymark/sync";

import { People } from "./people.ts";

/** What people arrange. */
export type ArrangedKind = "project" | "label" | "view";

/** Something people arrange. */
export type Arranged = Project | Label | SavedView;

/** The order of projects, labels, and filters. */
export class Ordering {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Sort by hand-made order; two devices can give the same key, so the id decides between them. */
  static inOrder<T extends { readonly id: string; readonly order: string }>(
    items: Iterable<T>,
  ): T[] {
    return [...items].sort((a, b) =>
      Comparison.first(
        OrderKeys.compare(a.order, b.order),
        OrderKeys.compare(a.id, b.id),
      ),
    );
  }

  /** Whether a label or filter is the user's own rather than a team's. */
  static isPersonal(entity: {
    readonly teamId?: string | null | undefined;
  }): boolean {
    return (entity.teamId ?? null) === null;
  }

  /** The project another is listed under: none when that one is not in the list itself. */
  listedUnder(project: Project): string | null {
    const parent = this.#state.project.get(project.parentId ?? "");
    return parent !== undefined && Ordering.#isListed(parent)
      ? parent.id
      : null;
  }

  /** Live, unarchived, non-Inbox projects outside teams, as a depth-first list. */
  projectTree(): { project: Project; depth: number }[] {
    const projects = Ordering.inOrder(
      [...this.#state.project.values()].filter((project) =>
        Ordering.#isListed(project),
      ),
    );
    const visit = (
      parentId: string | null,
      depth: number,
    ): { project: Project; depth: number }[] =>
      projects
        .filter((project) => this.listedUnder(project) === parentId)
        .flatMap((project) => [
          { project, depth },
          ...visit(project.id, depth + 1),
        ]);
    return visit(null, 0);
  }

  /** The user's own labels, in order. */
  ownLabels(): Label[] {
    return Ordering.inOrder(
      Lookup.live(this.#state.label).filter((entity) =>
        Ordering.isPersonal(entity),
      ),
    );
  }

  /** The user's own filters, in order. */
  ownFilters(): SavedView[] {
    return Ordering.inOrder(
      Lookup.live(this.#state.view).filter((entity) =>
        Ordering.isPersonal(entity),
      ),
    );
  }

  /** Everything listed beside an item, in order, itself among them. */
  besides(kind: ArrangedKind, item: Arranged): Arranged[] {
    const all: readonly Arranged[] = Lookup.live<Arranged>(this.#state[kind]);
    return Ordering.inOrder(
      all.filter(
        (other) =>
          (other.teamId ?? null) === (item.teamId ?? null) &&
          this.#shelfOf(other) === this.#shelfOf(item) &&
          !("isInbox" in other && (other.isInbox || other.archivedAt !== null)),
      ),
    );
  }

  /** Whether something can be put beside something else: in the same team, by someone who may, and not under itself. */
  mayStandBeside(item: Arranged, other: Arranged): boolean {
    const teamId = item.teamId ?? null;
    return (
      teamId === (other.teamId ?? null) &&
      (teamId === null || new People(this.#state).mayEdit(teamId)) &&
      item.id !== other.id &&
      (!("parentId" in item) ||
        !("parentId" in other) ||
        this.#hangsBeside(item, other))
    );
  }

  /** The user's own projects that one of them can go inside: none of them itself, under it, or too deep. */
  projectsAround(project: Project): { project: Project; depth: number }[] {
    const height = this.#heightOf(project.id);
    return this.projectTree().filter(
      ({ project: other }) =>
        !this.#isUnder(other.id, project.id) &&
        this.#depthOf(other.id) + 1 + height <= MAX_PROJECT_DEPTH,
    );
  }

  /** Whether another project can be made inside a project. */
  holdsProjects(project: Project): boolean {
    return (
      Ordering.#isListed(project) &&
      this.#depthOf(project.id) < MAX_PROJECT_DEPTH
    );
  }

  /** Whether a project is in the user's own list: not archived, not a team's, and not the Inbox. */
  static #isListed(project: Project): boolean {
    return (
      project.deletedAt === null &&
      project.archivedAt === null &&
      !project.isInbox &&
      Ordering.isPersonal(project)
    );
  }

  /** Where a project hangs; labels and filters hang nowhere. */
  #shelfOf(item: Arranged): string {
    return "parentId" in item
      ? `${this.listedUnder(item) ?? ""}/${item.folderId ?? ""}`
      : "";
  }

  /** Whether a project is another one or somewhere under it. */
  #isUnder(id: string | null, above: string): boolean {
    if (id === null) {
      return false;
    }
    return (
      id === above ||
      this.#isUnder(this.#state.project.get(id)?.parentId ?? null, above)
    );
  }

  /** How many projects a project is under. */
  #depthOf(id: string): number {
    const parentId = this.#state.project.get(id)?.parentId ?? null;
    return parentId === null ? 0 : 1 + this.#depthOf(parentId);
  }

  /** How many levels of projects are under a project. */
  #heightOf(id: string): number {
    const under = [...this.#state.project.values()].filter(
      (project) => project.parentId === id,
    );
    return Math.max(
      0,
      ...under.map((project) => 1 + this.#heightOf(project.id)),
    );
  }

  /** Whether a project, with all under it, can hang where another one does. */
  #hangsBeside(item: Project, other: Project): boolean {
    const parentId = this.listedUnder(other);
    const depth = parentId === null ? 0 : this.#depthOf(parentId) + 1;
    return (
      !this.#isUnder(other.id, item.id) &&
      depth + this.#heightOf(item.id) <= MAX_PROJECT_DEPTH
    );
  }
}
