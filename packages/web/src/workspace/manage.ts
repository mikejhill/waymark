/** @file What the Manage page lists, one kind of place at a time, and changing several places at once. */

import type { Label, Project, SavedView } from "@waymark/core";
import { Lookup, type WorkspaceState } from "@waymark/sync";

import { Ordering, type ArrangedKind } from "./ordering.ts";
import { People } from "./people.ts";
import { Places } from "./places.ts";
import { Teams } from "./teams.ts";
import type { ViewRef } from "./views.ts";

/** A project, label, or filter as the Manage page lists it. */
export interface ManagedPlace {
  /** Its kind and id, which no other place shares. */
  readonly key: string;
  readonly kind: ArrangedKind;
  readonly id: string;
  /** Its name, with the sign it is written with. */
  readonly title: string;
  readonly name: string;
  readonly ref: ViewRef;
  readonly depth: number;
  readonly favorite: boolean;
  readonly archived: boolean;
  /** Whether the user may rename it and choose its place in the list. */
  readonly editable: boolean;
  /** Whether the user may archive or delete it. */
  readonly ends: boolean;
}

/** Places under one heading, or under none. */
export interface ManagedGroup {
  readonly title: string | null;
  readonly places: readonly ManagedPlace[];
}

/** What the Manage page lists. */
export class ManagedPlaces {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The part of the Manage page that lists what a team has. */
  static teamPart(teamId: string): string {
    return `team/${teamId}`;
  }

  /** The team a part of the page is about, or null. */
  static teamOfPart(part: string): string | null {
    return part.startsWith("team/") ? part.slice("team/".length) : null;
  }

  /** The lists of the Manage page, each with its part of the address and its name. */
  parts(): readonly (readonly [string, string])[] {
    return [
      ["projects", "Projects"],
      ["filters", "Filters"],
      ["labels", "Labels"],
      ...new Teams(this.#state)
        .all()
        .map(({ id, name }) => [ManagedPlaces.teamPart(id), name] as const),
      ["library", "Library"],
    ];
  }

  /** What a part of the page lists: the places whose name has the text, in groups that have any. */
  in(part: string, text = ""): ManagedGroup[] {
    const needle = text.trim().toLowerCase();
    return this.#groupsOf(part)
      .map(({ title, places }) => ({
        title,
        places: places.filter((place) =>
          place.title.toLowerCase().includes(needle),
        ),
      }))
      .filter(({ places }) => places.length > 0);
  }

  /** Whether another label has a name, the user's own or a team's. Tasks would mix up the two. */
  isLabelTaken(name: string, id: string): boolean {
    return Lookup.live(this.#state.label).some(
      (other) =>
        other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
    );
  }

  /** A project as the page lists it. */
  #projectPlace(project: Project, depth = 0): ManagedPlace {
    const { id, name, favorite, archivedAt } = project;
    return {
      key: `project/${id}`,
      kind: "project",
      id,
      title: name,
      name,
      ref: { kind: "project", id },
      depth,
      favorite,
      archived: archivedAt !== null,
      editable: new People(this.#state).mayEdit(id),
      ends: new People(this.#state).mayEnd(project),
    };
  }

  /** A label as the page lists it. */
  #labelPlace(label: Label): ManagedPlace {
    const { id, name, favorite } = label;
    const mine = new People(this.#state).mayEdit(label.teamId ?? null);
    return {
      key: `label/${id}`,
      kind: "label",
      id,
      title: `@${name}`,
      name,
      ref: { kind: "label", name },
      depth: 0,
      favorite,
      archived: false,
      editable: mine,
      ends: mine,
    };
  }

  /** A filter as the page lists it. */
  #filterPlace(view: SavedView): ManagedPlace {
    const { id, name, favorite } = view;
    const mine = new People(this.#state).mayEdit(view.teamId ?? null);
    return {
      key: `view/${id}`,
      kind: "view",
      id,
      title: name,
      name,
      ref: { kind: "saved", id },
      depth: 0,
      favorite,
      archived: false,
      editable: mine,
      ends: mine,
    };
  }

  /** Projects that are out of the way, under a heading of their own. */
  #archivedGroup(projects: readonly Project[]): ManagedGroup {
    return {
      title: "Archived Projects",
      places: projects.map((project) => this.#projectPlace(project)),
    };
  }

  /** What a team has: its projects, folder by folder, then its filters and labels. */
  #teamGroups(teamId: string): ManagedGroup[] {
    const { loose, shelves, labels, views } = new Teams(this.#state).contentsOf(
      teamId,
    );
    const archived = new Places(this.#state)
      .archived()
      .filter((project) => project.teamId === teamId);
    return [
      { title: null, places: loose.map((each) => this.#projectPlace(each)) },
      ...shelves.map(({ folder, projects }) => ({
        title: folder.name,
        places: projects.map((each) => this.#projectPlace(each)),
      })),
      {
        title: "Filters",
        places: views.map((view) => this.#filterPlace(view)),
      },
      {
        title: "Labels",
        places: labels.map((label) => this.#labelPlace(label)),
      },
      this.#archivedGroup(archived),
    ];
  }

  /** Every group of a part of the page, whether or not anything is in it. */
  #groupsOf(part: string): ManagedGroup[] {
    const teamId = ManagedPlaces.teamOfPart(part);
    if (teamId !== null) {
      return this.#teamGroups(teamId);
    }
    switch (part) {
      case "filters":
        return [
          {
            title: null,
            places: new Ordering(this.#state)
              .ownFilters()
              .map((view) => this.#filterPlace(view)),
          },
        ];
      case "labels":
        return [
          {
            title: null,
            places: new Ordering(this.#state)
              .ownLabels()
              .map((label) => this.#labelPlace(label)),
          },
        ];
      default:
        return [
          {
            title: null,
            places: new Ordering(this.#state)
              .projectTree()
              .map(({ project, depth }) => this.#projectPlace(project, depth)),
          },
          // A team's are on the page of the team.
          this.#archivedGroup(
            new Places(this.#state)
              .archived()
              .filter((project) => (project.teamId ?? null) === null),
          ),
        ];
    }
  }
}
