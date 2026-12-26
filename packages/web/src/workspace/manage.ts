/** @file What the Manage page lists, one kind of place at a time, and changing several places at once. */

import type { Label, Project, SavedView } from "@waymark/core";
import {
  CommandRunner,
  LabelActions,
  Lookup,
  EntityActions,
  ProjectActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { BulkResult } from "./bulk.ts";
import { labelName } from "./fields.ts";
import {
  ownFilters,
  ownLabels,
  projectTree,
  type ArrangedKind,
} from "./ordering.ts";
import { mayEdit, mayEnd } from "./people.ts";
import { archivedProjects } from "./places.ts";
import { contentsOfTeam, teamsOf } from "./teams.ts";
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

/** What can be done with several places at once. */
export type PlaceChange =
  "favorite" | "unfavorite" | "archive" | "unarchive" | "delete";

/** The lists of the Manage page, each with its part of the address and its name. */
export function manageParts(
  state: WorkspaceState,
): readonly (readonly [string, string])[] {
  return [
    ["projects", "Projects"],
    ["filters", "Filters"],
    ["labels", "Labels"],
    ...teamsOf(state).map(({ id, name }) => [teamPart(id), name] as const),
    ["library", "Library"],
  ];
}

/** The part of the Manage page that lists what a team has. */
export function teamPart(teamId: string): string {
  return `team/${teamId}`;
}

/** The team a part of the page is about, or null. */
export function teamOfPart(part: string): string | null {
  return part.startsWith("team/") ? part.slice("team/".length) : null;
}

/** A project as the page lists it. */
function projectPlace(
  state: WorkspaceState,
  project: Project,
  depth = 0,
): ManagedPlace {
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
    editable: mayEdit(state, id),
    ends: mayEnd(state, project),
  };
}

/** A label as the page lists it. */
function labelPlace(state: WorkspaceState, label: Label): ManagedPlace {
  const { id, name, favorite } = label;
  const mine = mayEdit(state, label.teamId ?? null);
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
function filterPlace(state: WorkspaceState, view: SavedView): ManagedPlace {
  const { id, name, favorite } = view;
  const mine = mayEdit(state, view.teamId ?? null);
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
function archivedGroup(
  state: WorkspaceState,
  projects: readonly Project[],
): ManagedGroup {
  return {
    title: "Archived Projects",
    places: projects.map((project) => projectPlace(state, project)),
  };
}

/** What a team has: its projects, folder by folder, then its filters and labels. */
function teamGroups(state: WorkspaceState, teamId: string): ManagedGroup[] {
  const { loose, shelves, labels, views } = contentsOfTeam(state, teamId);
  const archived = archivedProjects(state).filter(
    (project) => project.teamId === teamId,
  );
  return [
    { title: null, places: loose.map((each) => projectPlace(state, each)) },
    ...shelves.map(({ folder, projects }) => ({
      title: folder.name,
      places: projects.map((each) => projectPlace(state, each)),
    })),
    {
      title: "Filters",
      places: views.map((view) => filterPlace(state, view)),
    },
    {
      title: "Labels",
      places: labels.map((label) => labelPlace(state, label)),
    },
    archivedGroup(state, archived),
  ];
}

/** Every group of a part of the page, whether or not anything is in it. */
function groupsOf(state: WorkspaceState, part: string): ManagedGroup[] {
  const teamId = teamOfPart(part);
  if (teamId !== null) {
    return teamGroups(state, teamId);
  }
  switch (part) {
    case "filters":
      return [
        {
          title: null,
          places: ownFilters(state).map((view) => filterPlace(state, view)),
        },
      ];
    case "labels":
      return [
        {
          title: null,
          places: ownLabels(state).map((label) => labelPlace(state, label)),
        },
      ];
    default:
      return [
        {
          title: null,
          places: projectTree(state).map(({ project, depth }) =>
            projectPlace(state, project, depth),
          ),
        },
        // A team's are on the page of the team.
        archivedGroup(
          state,
          archivedProjects(state).filter(
            ({ teamId }) => (teamId ?? null) === null,
          ),
        ),
      ];
  }
}

/** What a part of the page lists: the places whose name has the text, in groups that have any. */
export function managedIn(
  state: WorkspaceState,
  part: string,
  text = "",
): ManagedGroup[] {
  const needle = text.trim().toLowerCase();
  return groupsOf(state, part)
    .map(({ title, places }) => ({
      title,
      places: places.filter((place) =>
        place.title.toLowerCase().includes(needle),
      ),
    }))
    .filter(({ places }) => places.length > 0);
}

/** Whether a change would do anything to a place, and is the user's to make. */
function takes(place: ManagedPlace, change: PlaceChange): boolean {
  switch (change) {
    case "favorite":
      return !place.favorite && !place.archived;
    case "unfavorite":
      return place.favorite;
    case "archive":
      return place.kind === "project" && place.ends && !place.archived;
    case "unarchive":
      return place.ends && place.archived;
    case "delete":
      return place.ends;
  }
}

/** The changes that can be made to some of the places, in the order their buttons stand. */
export function changesFor(places: readonly ManagedPlace[]): PlaceChange[] {
  const can = (change: PlaceChange): boolean =>
    places.some((place) => takes(place, change));
  return [
    ...(["favorite", "unfavorite"] as const).filter(can).slice(0, 1),
    ...(["archive", "unarchive", "delete"] as const).filter(can),
  ];
}

/** Commands changing one place; none when it is gone already, as with the project it was in. */
function changeOne(
  context: ActionContext,
  { kind, id }: ManagedPlace,
  change: PlaceChange,
): Command[] {
  const { state } = context;
  if (state[kind].get(id)?.deletedAt !== null) {
    return [];
  }
  switch (change) {
    case "favorite":
    case "unfavorite":
      return new EntityActions(context).toggleFavorite(kind, id);
    case "archive":
    case "unarchive":
      return new ProjectActions(context).setArchived(id, change === "archive");
    case "delete": {
      const label = kind === "label" ? state.label.get(id) : undefined;
      return label === undefined
        ? new EntityActions(context).trash(kind, id)
        : new LabelActions(context).delete(label);
    }
  }
}

/** What each change says once it is made. */
const DONE: Readonly<Record<PlaceChange, string>> = {
  favorite: "Added to favorites:",
  unfavorite: "Removed from favorites:",
  archive: "Archived",
  unarchive: "Unarchived",
  delete: "Deleted",
};

/** What a kind of place is called, and several of them. */
const NOUNS: Readonly<Record<ArrangedKind, readonly [string, string]>> = {
  project: ["project", "projects"],
  label: ["label", "labels"],
  view: ["filter", "filters"],
};

/** "3 projects", or the name of a single one. */
function namesOf(places: readonly ManagedPlace[]): string {
  const [first] = places;
  if (first === undefined || places.length === 1) {
    return first?.title ?? "nothing";
  }
  const isOneKind = places.every(({ kind }) => kind === first.kind);
  return `${String(places.length)} ${isOneKind ? NOUNS[first.kind][1] : "places"}`;
}

/** What went to the trash inside the deleted projects without being picked: ", with 2 projects inside". */
function alongText(
  before: WorkspaceState,
  after: WorkspaceState,
  picked: readonly ManagedPlace[],
): string {
  const gone =
    Lookup.live(before.project).length - Lookup.live(after.project).length;
  const along = gone - picked.filter(({ kind }) => kind === "project").length;
  return along > 0
    ? `, with ${String(along)} ${NOUNS.project[along === 1 ? 0 : 1]} inside`
    : "";
}

/** Change several places at once, leaving out those it does not fit. */
export function changePlaces(
  context: ActionContext,
  places: readonly ManagedPlace[],
  change: PlaceChange,
): BulkResult {
  const fitting = places.filter((place) => takes(place, change));
  // One after another: a task can have two of the labels, and a project be inside another.
  let { state } = context;
  const commands = fitting.flatMap((place) => {
    const made = changeOne({ ...context, state }, place, change);
    for (const command of made) {
      ({ state } = CommandRunner.applyTo(state, command));
    }
    return made;
  });
  return commands.length === 0
    ? { ok: false, error: "This cannot be changed here." }
    : {
        ok: true,
        commands,
        label: `${DONE[change]} ${namesOf(fitting)}${change === "delete" ? alongText(context.state, state, fitting) : ""}`,
      };
}

/** Whether another label has a name, the user's own or a team's. Tasks would mix up the two. */
export function isLabelTaken(
  state: WorkspaceState,
  name: string,
  id: string,
): boolean {
  return Lookup.live(state.label).some(
    (other) =>
      other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
  );
}

/** Give a label another name, also on the tasks that have it, or say why it cannot have it. */
export function labelRenamed(
  context: ActionContext,
  label: Label,
  typed: string,
): BulkResult {
  const name = labelName(typed);
  if (name === null) {
    return { ok: false, error: "A label is one word without spaces." };
  }
  if (isLabelTaken(context.state, name, label.id)) {
    return { ok: false, error: `There is already a label named @${name}.` };
  }
  return {
    ok: true,
    commands: new LabelActions(context).rename(label, name),
    label: `Renamed @${label.name} to @${name}`,
  };
}

/** Give a place another name, or say why it cannot have it. */
export function placeRenamed(
  context: ActionContext,
  { kind, id, name }: ManagedPlace,
  typed: string,
): BulkResult {
  if (kind !== "label") {
    return {
      ok: true,
      commands: new EntityActions(context).rename(kind, id, typed),
      label: `Renamed ${name} to ${typed}`,
    };
  }
  const label = context.state.label.get(id);
  return label === undefined
    ? { ok: false, error: "This label is gone." }
    : labelRenamed(context, label, typed);
}
