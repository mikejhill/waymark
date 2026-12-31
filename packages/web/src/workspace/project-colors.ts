/** @file The color of each project, which tells it from the others wherever its name stands. */

import {
  Comparison,
  OrderKeys,
  type ColorName,
  type Project,
} from "@waymark/core";
import {
  EntityActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

/** Finds and changes the colors of projects. */
export class ProjectColors {
  /** The hue of each named color, in degrees around the wheel. How light and how strong they are is up to the theme. */
  static readonly hues: Readonly<Record<Exclude<ColorName, "slate">, number>> =
    {
      red: 25,
      orange: 52,
      amber: 82,
      lime: 122,
      green: 150,
      teal: 180,
      cyan: 212,
      blue: 248,
      indigo: 275,
      violet: 305,
      pink: 350,
    };
  /** What every project starts with, which stands for a color Waymark picks. */
  static readonly automatic = "slate";
  /** The color of a project that is to have none. */
  static readonly none = "gray";
  /** What Waymark picks from: all but red, which says that something is late. */
  static readonly #picks = Object.values(ProjectColors.hues).slice(1);
  // A change makes a new map, so each map is gone through once.
  static readonly #found = new WeakMap<
    WorkspaceState["project"],
    ReadonlyMap<string, number>
  >();

  readonly #projects: WorkspaceState["project"];

  constructor(state: WorkspaceState) {
    this.#projects = state.project;
  }

  /** A project's hue; undefined for the Inbox, and for one that is to be gray. */
  hueOf(projectId: string): number | undefined {
    const hues =
      ProjectColors.#found.get(this.#projects) ??
      ProjectColors.#spread(this.#projects);
    ProjectColors.#found.set(this.#projects, hues);
    return hues.get(projectId);
  }

  /** The color chosen for a project, or that Waymark is to pick one. */
  static chosen({ color }: Project): string {
    return color === ProjectColors.none ||
      ProjectColors.#named(color) !== undefined
      ? color
      : ProjectColors.automatic;
  }

  /** Commands that give a project a color. */
  static choose(
    context: ActionContext,
    { id }: Project,
    color: string,
  ): Command[] {
    return [
      new EntityActions(context).update({
        kind: "project",
        id,
        changes: { color },
      }),
    ];
  }

  /** The hue of a color, if it has a name here. */
  static #named(color: string): number | undefined {
    return new Map(Object.entries(ProjectColors.hues)).get(color);
  }

  /**
   * Give every project a hue: the one chosen, or else one of its own, by its id. When that is taken,
   * it gets a free one some steps on, the older project first, so that a new project changes no other.
   */
  static #spread(
    projects: WorkspaceState["project"],
  ): ReadonlyMap<string, number> {
    const hues = new Map<string, number>();
    const waiting: Project[] = [];
    for (const project of projects.values()) {
      const hue = ProjectColors.#named(project.color);
      if (hue !== undefined) {
        hues.set(project.id, hue);
      } else if (
        !project.isInbox &&
        project.deletedAt === null &&
        project.color !== ProjectColors.none
      ) {
        waiting.push(project);
      }
    }
    const picks = ProjectColors.#picks;
    const taken = new Set<number>();
    waiting.sort((a, b) =>
      Comparison.first(
        OrderKeys.compare(a.createdAt, b.createdAt),
        OrderKeys.compare(a.id, b.id),
      ),
    );
    for (const { id } of waiting) {
      if (taken.size === picks.length) {
        taken.clear();
      }
      let first = 0;
      for (let at = 0; at < id.length; at += 1) {
        first = (first * 31 + id.charCodeAt(at)) % 9973;
      }
      const free = picks
        .flatMap((_, step) => picks[(first + step * 3) % picks.length] ?? [])
        .filter((pick) => !taken.has(pick));
      for (const hue of free.slice(0, 1)) {
        taken.add(hue);
        hues.set(id, hue);
      }
    }
    return hues;
  }
}
