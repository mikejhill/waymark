/** @file What each keyboard shortcut does (P5). */

import type { Priority } from "@waymark/core";

import type {
  KeyedField,
  ShortcutAction,
  ViewRef,
} from "../workspace/index.ts";
import { KeyTargets, type KeyScope } from "./key-targets.ts";
import { ListTravel } from "./list-travel.ts";
import { Reach } from "./reach.ts";
import { SectionKeys } from "./section-keys.ts";
import { TaskKeys } from "./task-keys.ts";

/** What the keys can open over the page, and undoing. */
export interface ShellActions {
  readonly undo: () => void;
  readonly addTask: () => void;
  readonly search: () => void;
  readonly listKeys: () => void;
}

/** What to do for each shortcut. */
export type ShortcutHandlers = Readonly<Record<ShortcutAction, () => void>>;

/** Gives every shortcut its work: on the list, on a section, on tasks, or on the page. */
export class ShortcutActions {
  readonly #scope: KeyScope;
  readonly #shell: ShellActions;
  readonly #travel: ListTravel;
  readonly #sections: SectionKeys;
  readonly #tasks: TaskKeys;

  constructor(scope: KeyScope, shell: ShellActions) {
    const targets = new KeyTargets(scope);
    const travel = new ListTravel(scope, targets);
    this.#scope = scope;
    this.#shell = shell;
    this.#travel = travel;
    this.#sections = new SectionKeys(scope.controller, (id) => {
      travel.goOnAfterSection(id);
    });
    this.#tasks = new TaskKeys(scope, targets);
  }

  /** One handler per shortcut. */
  all(): ShortcutHandlers {
    return {
      ...this.#onList(),
      ...this.#onTasks(),
      ...this.#onFields(),
      ...this.#onPage(),
    };
  }

  /** Going through the list, and what is for a section as well as for a task. */
  #onList(): Pick<
    ShortcutHandlers,
    | "next"
    | "previous"
    | "fold"
    | "unfold"
    | "open"
    | "editTitle"
    | "moveUp"
    | "moveDown"
    | "delete"
  > {
    const travel = this.#travel;
    const tasks = this.#tasks;
    return {
      next: () => {
        this.#step(1);
      },
      previous: () => {
        this.#step(-1);
      },
      fold: () => {
        travel.fold(true);
      },
      unfold: () => {
        travel.fold(false);
      },
      open: () => {
        if (!travel.toggleHeading()) {
          tasks.open();
        }
      },
      editTitle: () => {
        const isOnHeading = travel.withSection((id) => {
          this.#sections.rename(id);
        });
        if (!isOnHeading) {
          tasks.editTitle();
        }
      },
      moveUp: () => {
        this.#moveBy(-1);
      },
      moveDown: () => {
        this.#moveBy(1);
      },
      delete: () => {
        this.#delete();
      },
    };
  }

  /** What changes tasks. */
  #onTasks(): Pick<
    ShortcutHandlers,
    | "complete"
    | "indent"
    | "outdent"
    | "mark"
    | "asText"
    | "taskMenu"
    | `priority${Priority}`
  > {
    const tasks = this.#tasks;
    const priority = (value: Priority) => (): void => {
      tasks.setPriority(value);
    };
    return {
      complete: () => {
        tasks.complete();
      },
      indent: () => {
        tasks.indent();
      },
      outdent: () => {
        tasks.outdent();
      },
      mark: () => {
        tasks.mark();
      },
      asText: () => {
        tasks.editAsText();
      },
      taskMenu: () => {
        tasks.openMenu();
      },
      priority1: priority(1),
      priority2: priority(2),
      priority3: priority(3),
      priority4: priority(4),
    };
  }

  /** What goes to a field of a task. */
  #onFields(): Pick<ShortcutHandlers, KeyedField> {
    const toField = (field: KeyedField) => (): void => {
      this.#tasks.toField(field);
    };
    return {
      project: toField("project"),
      section: toField("section"),
      assignee: toField("assignee"),
      labels: toField("labels"),
      due: toField("due"),
      deadline: toField("deadline"),
      reminders: toField("reminders"),
    };
  }

  /** What is for the page, and going to another. */
  #onPage(): Pick<
    ShortcutHandlers,
    | "addTask"
    | "palette"
    | "more"
    | "display"
    | "undo"
    | "help"
    | "close"
    | "notifications"
    | "goInbox"
    | "goToday"
    | "goUpcoming"
    | "goEverything"
    | "goManage"
  > {
    const { controller, clearMarks } = this.#scope;
    const goTo = (ref: ViewRef) => (): void => {
      controller.navigate(ref);
    };
    return {
      addTask: this.#shell.addTask,
      palette: this.#shell.search,
      undo: this.#shell.undo,
      help: this.#shell.listKeys,
      more: () => {
        Reach.header("more");
      },
      display: () => {
        Reach.header("display");
      },
      close: () => {
        controller.openTask(null);
        clearMarks();
      },
      notifications: goTo({ kind: "notifications" }),
      goInbox: goTo({ kind: "builtin", id: "inbox" }),
      goToday: goTo({ kind: "builtin", id: "today" }),
      goUpcoming: goTo({ kind: "builtin", id: "upcoming" }),
      goEverything: goTo({ kind: "builtin", id: "everything" }),
      goManage: goTo({ kind: "manage" }),
    };
  }

  /** Go on or back: on a page of places through its rows, or else through the list. */
  #step(step: 1 | -1): void {
    if (!Reach.row(step)) {
      this.#travel.move(step);
    }
  }

  /** Move the section or the task the keys are at. */
  #moveBy(step: 1 | -1): void {
    const isOnHeading = this.#travel.withSection((id) => {
      this.#sections.move(id, step);
    });
    if (!isOnHeading) {
      this.#tasks.moveBy(step);
    }
  }

  /** Delete the section or the task the keys are at. Selected tasks come first, as for every key that changes several. */
  #delete(): void {
    const isOnHeading =
      this.#scope.marked.length === 0 &&
      this.#travel.withSection((id) => {
        this.#sections.remove(id);
      });
    if (!isOnHeading) {
      this.#tasks.delete();
    }
  }
}
