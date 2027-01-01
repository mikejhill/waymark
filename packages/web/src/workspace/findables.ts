/** @file Everything the search can find. */

import { InlineText, type Priority } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { AppAddress } from "../shared/app-address.ts";
import { FullPage } from "../shared/full-page.ts";
import { FindKeys } from "./find-keys.ts";
import { ManagedPlaces } from "./manage.ts";
import { Places } from "./places.ts";
import { Routes } from "./routes.ts";
import { ShortcutList } from "./shortcut-list.ts";
import { Teams } from "./teams.ts";
import { Views, type ViewRef } from "./views.ts";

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
export type FindCommand =
  "add" | "speak" | "undo" | "redo" | "shortcuts" | "team" | "signout" | "page";

/** What choosing a result does. */
type FindTarget =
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

/** Everything the search can find. */
export class Findables {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The pages that have keys of their own. */
  static mainPages(): Findable[] {
    const pages: readonly (readonly [string, ViewRef])[] = [
      ["Inbox", { kind: "builtin", id: "inbox" }],
      ["Today", { kind: "builtin", id: "today" }],
      ["Upcoming", { kind: "builtin", id: "upcoming" }],
      ["Everything", { kind: "builtin", id: "everything" }],
      ["Manage", { kind: "manage" }],
      ["Notifications", { kind: "notifications" }],
    ];
    return pages.map(([title, ref]) => {
      const keys = ShortcutList.keysFor(title);
      return Findables.#place(
        "page",
        title,
        ref,
        keys === null ? {} : { keys },
      );
    });
  }

  /** A task as a result, with its project beside it. */
  taskResult(id: string): Findable | null {
    const task = this.#state.task.get(id);
    if (task?.deletedAt !== null || task.completedAt !== null) {
      return null;
    }
    const project = this.#state.project.get(task.projectId)?.name;
    return {
      key: FindKeys.ofTask(id),
      kind: "task",
      title: InlineText.plain(task.title),
      ...(project === undefined ? {} : { context: project }),
      priority: task.priority,
      target: { type: "task", id },
    };
  }

  /** Everything but tasks, by the heading it goes under, in the order of the headings. */
  all(): ReadonlyMap<string, readonly Findable[]> {
    const places = this.#ownPlaces();
    const ofKind = (kind: FindKind): Findable[] =>
      places.filter((each) => each.kind === kind);
    return new Map([
      ["Projects", this.#projects(places)],
      ["Labels", ofKind("label")],
      ["Filters", ofKind("filter")],
      ["Go To", [...Findables.mainPages(), ...this.#otherPages()]],
      [
        "Settings",
        Views.settingsSections.map(([section, name]) =>
          Findables.#place(
            "setting",
            name,
            { kind: "settings", section },
            { context: "Settings" },
          ),
        ),
      ],
      ["Commands", Findables.#commands()],
    ]);
  }

  /** A place as a result. */
  static #place(
    kind: FindKind,
    title: string,
    ref: ViewRef,
    more: Pick<Findable, "context" | "keys"> = {},
  ): Findable {
    const target = { type: "place", ref } as const;
    return { key: Routes.hashOf(ref), kind, title, target, ...more };
  }

  /** The pages that are neither a view nor a project. */
  #otherPages(): Findable[] {
    return [
      Findables.#place("page", "Completed", { kind: "completed" }),
      Findables.#place("page", "Progress", { kind: "progress" }),
      Findables.#place("page", "Audit trail", {
        kind: "history",
        of: "all",
        id: "",
      }),
      Findables.#place("page", "Templates", { kind: "templates" }),
      Findables.#place("page", "Trash", { kind: "trash" }),
      Findables.#place("page", "Help", { kind: "help" }),
      Findables.#place("page", "What Is New", { kind: "changes" }),
      ...new ManagedPlaces(this.#state)
        .parts()
        .map(([part, name]) =>
          Findables.#place(
            "page",
            name,
            { kind: "manage", part },
            { context: "Manage" },
          ),
        ),
    ];
  }

  /** Projects in their order, then teams, then projects that are put away. */
  #projects(places: readonly Findable[]): Findable[] {
    return [
      ...places.filter(({ kind }) => kind === "project"),
      ...new Teams(this.#state)
        .all()
        .map(({ id, name }) =>
          Findables.#place(
            "team",
            name,
            { kind: "team", id },
            { context: "Team" },
          ),
        ),
      ...new Places(this.#state)
        .archived()
        .map(({ id, name }) =>
          Findables.#place(
            "project",
            name,
            { kind: "project", id },
            { context: "Archived" },
          ),
        ),
    ];
  }

  /** Projects, labels, and filters as results, in their order. */
  #ownPlaces(): Findable[] {
    return new Places(this.#state).all().flatMap(({ ref, label }) => {
      if (ref.kind === "project") {
        const teamId = this.#state.project.get(ref.id)?.teamId ?? "";
        const team = this.#state.team.get(teamId)?.name;
        const more = team === undefined ? {} : { context: team };
        return Findables.#place("project", label, ref, more);
      }
      if (ref.kind === "label") {
        return Findables.#place("label", ref.name, ref);
      }
      return ref.kind === "saved" ? Findables.#place("filter", label, ref) : [];
    });
  }

  /** What can be done from here; the names are those the app knows them by. */
  static #commands(): Findable[] {
    const command = (
      id: FindCommand,
      title: string,
      does = title,
    ): Findable => {
      const keys = ShortcutList.keysFor(does);
      return {
        key: `command/${id}`,
        kind: "command",
        title,
        ...(keys === null ? {} : { keys }),
        target: { type: "command", id },
      };
    };
    const adding = (title: string, part: string): Findable =>
      Findables.#place("command", title, {
        kind: "manage",
        part,
        adding: true,
      });
    return [
      command("add", "Add a Task", "Add a task"),
      command("speak", "Speak Tasks", "Speak tasks"),
      adding("New Project", "projects"),
      command("undo", "Undo"),
      command("shortcuts", "Keyboard Shortcuts", "Show these shortcuts"),
      command("redo", "Redo"),
      adding("New Filter", "filters"),
      adding("New Label", "labels"),
      command("team", "New Team"),
      ...(AppAddress.inHomeAssistant ? [] : [command("signout", "Sign Out")]),
      ...(FullPage.other === null
        ? []
        : [
            command(
              "page",
              FullPage.isOn ? "Show in Home Assistant" : "Open Full Page",
            ),
          ]),
    ];
  }
}
