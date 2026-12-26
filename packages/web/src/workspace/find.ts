/** @file What a search finds, in groups with the best fit first: tasks, places, settings, and commands (P5). */

import { searchParts, type Priority } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { fitOf } from "./fit.js";
import { manageParts } from "./manage.js";
import { archivedProjects, favoritesOf, placesOf } from "./places.js";
import { hashOf } from "./routes.js";
import { keysFor } from "./shortcuts.js";
import { teamsOf } from "./teams.js";
import { findTasks, SETTINGS_SECTIONS, type ViewRef } from "./views.js";

/** What kind of thing a result is, which its sign shows. */
export type FindKind =
  | "task"
  | "project"
  | "team"
  | "label"
  | "filter"
  | "page"
  | "setting"
  | "command";

/** What can be done from the search besides going somewhere. */
export type FindCommand = "add" | "undo" | "shortcuts" | "team" | "signout";

/** What choosing a result does. */
export type FindTarget =
  | { readonly type: "place"; readonly ref: ViewRef }
  | { readonly type: "task"; readonly id: string }
  | { readonly type: "command"; readonly id: FindCommand };

/** One thing that can be found. */
export interface Findable {
  /** Names it among all of them, and on another day. */
  readonly key: string;
  readonly kind: FindKind;
  readonly title: string;
  /** Where it is, or what more there is to say. */
  readonly context?: string;
  /** The keys that do the same. */
  readonly keys?: string;
  /** A task's priority, for its box. */
  readonly priority?: Priority;
  readonly target: FindTarget;
}

/** Results of one kind under a heading. */
export interface FoundGroup {
  readonly title: string;
  readonly items: readonly Findable[];
  /** How many there are in all, with those that are left out. */
  readonly total: number;
}

/** A sign in front of what is typed that keeps the search to one kind. */
export interface FindScope {
  readonly sign: string;
  readonly title: string;
}

/** The kinds that a sign finds; the first two are the signs of a task's line. */
export const FIND_SCOPES: readonly FindScope[] = [
  { sign: "#", title: "Projects" },
  { sign: "@", title: "Labels" },
  { sign: ">", title: "Commands" },
];

/** What is typed, without the sign that says which kind is meant. */
export function scopeOf(typed: string): {
  readonly scope: FindScope | null;
  readonly text: string;
} {
  const line = typed.trimStart();
  const scope = FIND_SCOPES.find(({ sign }) => line.startsWith(sign)) ?? null;
  return { scope, text: (scope === null ? line : line.slice(1)).trim() };
}

/** The words typed, and each phrase in quotes as a whole, in lower case. */
function wordsOf(text: string): readonly string[] {
  return text === "" ? [] : searchParts(text);
}

/** What a search is asked. */
export interface FindRequest {
  readonly state: WorkspaceState;
  readonly typed: string;
  /** What was opened before, the latest first, by its key. */
  readonly recent: readonly string[];
  /** The headings whose results all show. */
  readonly whole: ReadonlySet<string>;
}

/** A place as a result. */
function place(
  kind: FindKind,
  title: string,
  ref: ViewRef,
  more: Pick<Findable, "context" | "keys"> = {},
): Findable {
  const target = { type: "place", ref } as const;
  return { key: hashOf(ref), kind, title, target, ...more };
}

/** The key of a task. */
export function taskFindKey(id: string): string {
  return `task/${id}`;
}

/** A task as a result, with its project beside it. */
function taskResult(state: WorkspaceState, id: string): Findable | null {
  const task = state.task.get(id);
  if (task?.deletedAt !== null || task.completedAt !== null) {
    return null;
  }
  const project = state.project.get(task.projectId)?.name;
  return {
    key: taskFindKey(id),
    kind: "task",
    title: task.title,
    ...(project === undefined ? {} : { context: project }),
    priority: task.priority,
    target: { type: "task", id },
  };
}

/** The pages that have keys of their own. */
function mainPages(): Findable[] {
  const pages: readonly (readonly [string, ViewRef])[] = [
    ["Inbox", { kind: "builtin", id: "inbox" }],
    ["Today", { kind: "builtin", id: "today" }],
    ["Upcoming", { kind: "builtin", id: "upcoming" }],
    ["Everything", { kind: "builtin", id: "everything" }],
    ["Manage", { kind: "manage" }],
    ["Notifications", { kind: "notifications" }],
  ];
  return pages.map(([title, ref]) => {
    const keys = keysFor(title);
    return place("page", title, ref, keys === null ? {} : { keys });
  });
}

/** The other pages. */
function otherPages(state: WorkspaceState): Findable[] {
  return [
    place("page", "Completed", { kind: "completed" }),
    place("page", "Progress", { kind: "progress" }),
    place("page", "History", { kind: "history", of: "all", id: "" }),
    place("page", "Templates", { kind: "templates" }),
    place("page", "Trash", { kind: "trash" }),
    place("page", "Help", { kind: "help" }),
    place("page", "What Is New", { kind: "changes" }),
    ...manageParts(state).map(([part, name]) =>
      place("page", name, { kind: "manage", part }, { context: "Manage" }),
    ),
  ];
}

/** Projects in their order, then teams, then projects that are put away. */
function projects(
  state: WorkspaceState,
  places: readonly Findable[],
): Findable[] {
  return [
    ...places.filter(({ kind }) => kind === "project"),
    ...teamsOf(state).map(({ id, name }) =>
      place("team", name, { kind: "team", id }, { context: "Team" }),
    ),
    ...archivedProjects(state).map(({ id, name }) =>
      place("project", name, { kind: "project", id }, { context: "Archived" }),
    ),
  ];
}

/** Projects, labels, and filters as results, in their order. */
function ownPlaces(state: WorkspaceState): Findable[] {
  return placesOf(state).flatMap(({ ref, label }) => {
    if (ref.kind === "project") {
      const teamId = state.project.get(ref.id)?.teamId ?? "";
      const team = state.team.get(teamId)?.name;
      const more = team === undefined ? {} : { context: team };
      return place("project", label, ref, more);
    }
    if (ref.kind === "label") {
      return place("label", ref.name, ref);
    }
    return ref.kind === "saved" ? place("filter", label, ref) : [];
  });
}

/** What can be done from here; the names are those the app knows them by. */
function commands(): Findable[] {
  const command = (id: FindCommand, title: string, does = title): Findable => {
    const keys = keysFor(does);
    return {
      key: `command/${id}`,
      kind: "command",
      title,
      ...(keys === null ? {} : { keys }),
      target: { type: "command", id },
    };
  };
  const adding = (title: string, part: string): Findable =>
    place("command", title, { kind: "manage", part, adding: true });
  return [
    command("add", "Add a Task", "Add a task"),
    adding("New Project", "projects"),
    command("undo", "Undo"),
    command("shortcuts", "Keyboard Shortcuts", "Show these shortcuts"),
    adding("New Filter", "filters"),
    adding("New Label", "labels"),
    command("team", "New Team"),
    command("signout", "Sign Out"),
  ];
}

/** Everything but tasks, by the heading it goes under, in the order of the headings. */
function everything(
  state: WorkspaceState,
): ReadonlyMap<string, readonly Findable[]> {
  const places = ownPlaces(state);
  const ofKind = (kind: FindKind): Findable[] =>
    places.filter((each) => each.kind === kind);
  return new Map([
    ["Projects", projects(state, places)],
    ["Labels", ofKind("label")],
    ["Filters", ofKind("filter")],
    ["Go To", [...mainPages(), ...otherPages(state)]],
    [
      "Settings",
      SETTINGS_SECTIONS.map(([section, name]) =>
        place(
          "setting",
          name,
          { kind: "settings", section },
          { context: "Settings" },
        ),
      ),
    ],
    ["Commands", commands()],
  ]);
}

/** How many results a heading shows at first. */
const SHOWN = 5;

/** The first results of a heading, or all of them once they were asked for. */
function cut(
  title: string,
  items: readonly Findable[],
  whole: boolean,
): FoundGroup[] {
  // One more fits where the row that shows the rest would be.
  const limit = whole || items.length === SHOWN + 1 ? items.length : SHOWN;
  return items.length === 0
    ? []
    : [{ title, items: items.slice(0, limit), total: items.length }];
}

/** Before anything is typed: what was open lately, and the ways to go on. */
function atFirst({ state, recent, whole }: FindRequest): FoundGroup[] {
  const all = everything(state);
  const known = new Map(
    [...all.values()].flat().map((each) => [each.key, each]),
  );
  const pages = mainPages();
  const main = new Set(pages.map(({ key }) => key));
  const lately = recent
    .filter((key) => !main.has(key))
    .flatMap(
      (key) =>
        known.get(key) ??
        (key.startsWith("task/")
          ? (taskResult(state, key.slice("task/".length)) ?? [])
          : []),
    )
    .slice(0, SHOWN);
  const favorites = favoritesOf(state).flatMap(
    ({ ref }) => known.get(hashOf(ref)) ?? [],
  );
  return [
    ...cut("Recent", lately, true),
    ...cut("Go To", pages, true),
    ...cut("Favorites", favorites, whole.has("Favorites")),
    ...cut("Commands", all.get("Commands") ?? [], whole.has("Commands")),
  ];
}

/** Results with how well they fit. */
interface Fitting {
  readonly title: string;
  readonly items: readonly Findable[];
  /** The best fit among them; lower is better. */
  readonly best: number;
}

/** The results that hold every word, best first, and among equals what was open lately. */
function fitting(
  title: string,
  items: readonly Findable[],
  { recent }: FindRequest,
  words: readonly string[],
): Fitting {
  const age = (key: string): number => {
    const at = recent.indexOf(key);
    return at === -1 ? recent.length : at;
  };
  const found = items
    .flatMap((item) => {
      // "settings data" finds what is called Your Data and stands in Settings.
      const fit =
        fitOf(item.title, words) ??
        (fitOf(`${item.title} ${item.context ?? ""}`, words) === null
          ? null
          : 4);
      return fit === null ? [] : [{ item, fit }];
    })
    .sort((a, b) => a.fit - b.fit || age(a.item.key) - age(b.item.key));
  return {
    title,
    items: found.map(({ item }) => item),
    best: found[0]?.fit ?? Number.POSITIVE_INFINITY,
  };
}

/** Find what fits what is typed, or what is of use before anything is. */
export function find(request: FindRequest): FoundGroup[] {
  const { state, whole } = request;
  const { scope, text } = scopeOf(request.typed);
  if (scope === null && text === "") {
    return atFirst(request);
  }
  const words = wordsOf(text);
  const all = everything(state);
  if (scope !== null) {
    const items = all.get(scope.title) ?? [];
    return words.length === 0
      ? cut(scope.title, items, true)
      : cut(
          scope.title,
          fitting(scope.title, items, request, words).items,
          true,
        );
  }
  const tasks = fitting(
    "Tasks",
    findTasks(state, text, Number.POSITIVE_INFINITY).flatMap(
      ({ id }) => taskResult(state, id) ?? [],
    ),
    request,
    words,
  );
  // The heading with the closest fit is first; among equals, tasks are, as there are most of them.
  return [
    tasks,
    ...[...all].map(([title, items]) => fitting(title, items, request, words)),
  ]
    .sort((a, b) => a.best - b.best)
    .flatMap(({ title, items }) => cut(title, items, whole.has(title)));
}

/** A title in parts, those that fit what is typed marked. */
export function markedParts(
  title: string,
  typed: string,
): { readonly text: string; readonly found: boolean }[] {
  const words = wordsOf(scopeOf(typed).text);
  const lower = title.toLowerCase();
  const isFound = Array.from({ length: title.length }, () => false);
  // Some letters are longer in lower case, and then the places would not be the same.
  for (const word of lower.length === title.length ? words : []) {
    const start = ` ${lower}`.indexOf(` ${word}`);
    const at = start === -1 ? lower.indexOf(word) : start;
    if (at !== -1) {
      isFound.fill(true, at, at + word.length);
    }
  }
  const parts: { text: string; found: boolean }[] = [];
  for (let index = 0; index < title.length; index += 1) {
    const found = isFound[index] === true;
    const last = parts.at(-1);
    if (last?.found === found) {
      last.text += title.charAt(index);
    } else {
      parts.push({ text: title.charAt(index), found });
    }
  }
  return parts;
}
