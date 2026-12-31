/** @file A small page with a list and the open task, drawn as the app draws them, for the keys to work on. */

import type { Task } from "@waymark/core";
import type { Command } from "@waymark/sync";

import type { Controller } from "../../src/ui/Controller.tsx";
import type { KeyScope } from "../../src/ui/key-targets.ts";
import { ListStops, type Stop } from "../../src/ui/list-stops.ts";
import { MarkedTasks } from "../../src/ui/marked-tasks.ts";
import { Pointing } from "../../src/ui/Pointing.tsx";
import type { RowWork } from "../../src/ui/RowWork.tsx";
import {
  AddPlaces,
  Folds,
  ProjectActions,
  TaskLineActions,
  ViewResolver,
  type ResolvedView,
  type ViewRef,
} from "../../src/workspace/index.ts";
import { Workspace, Workspaces } from "../workspace-fixtures.ts";

/** A screen that shows one view of a workspace, and keeps what it was asked for. */
export class Screen {
  readonly #page = document;
  readonly ws: Workspace;
  readonly viewRef: ViewRef;
  /** The labels of the commands that ran, and the messages that were shown. */
  readonly said: (string | null)[] = [];
  readonly navigated: ViewRef[] = [];
  readonly editedAsText: string[] = [];
  readonly pointing = new Pointing((id) => {
    this.selectedId = id;
  });
  /** What is typed in a row. */
  work: RowWork | null = null;
  openId: string | null = null;
  selectedId: string | null = null;
  marks: ReadonlySet<string> = MarkedTasks.none;
  readonly controller: Controller;

  constructor(ws: Workspace, viewRef: ViewRef) {
    this.ws = ws;
    this.viewRef = viewRef;
    const offered: Partial<Controller> = {
      context: () => this.ws.context(),
      run: (commands, label) => this.#run(commands, label),
      navigate: (ref) => {
        this.navigated.push(ref);
      },
      openTask: (id) => {
        this.openId = id;
        this.draw();
      },
      selectTask: (id) => {
        this.selectedId = id;
      },
      toggleMark: (id) => {
        this.marks = MarkedTasks.toggled(this.marks, id);
      },
      workOn: (work) => {
        this.work = work;
        if (work?.kind === "field") {
          this.draw();
        }
      },
      notify: (message) => {
        this.said.push(message);
      },
      inHand: (id) => {
        const task = this.ws.state.task.get(id);
        return task === undefined ? [] : [task];
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that the keys use
    this.controller = offered as Controller;
    this.draw();
  }

  /** The Inbox with a few lines of tasks in it, in sections where a line names one. */
  static inbox(
    lines: readonly string[],
    sections: readonly string[] = [],
  ): Screen {
    const ws = new Workspace();
    for (const name of sections) {
      ws.run(
        new ProjectActions(ws.context()).addSection(
          ws.projectId("Inbox"),
          name,
        ),
      );
    }
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return new Screen(ws, { kind: "builtin", id: "inbox" });
  }

  /** The view as it is now. */
  get view(): ResolvedView {
    const { state, now } = this.ws;
    return new Folds(state).hide(
      new ViewResolver(state).resolve(this.viewRef, now),
      "screen",
    );
  }

  /** What the arrows go through. */
  get stops(): readonly Stop[] {
    const { state } = this.ws;
    return ListStops.of(
      this.view,
      "list",
      new AddPlaces(state).linesOf(this.viewRef, this.view, "list"),
    );
  }

  /** The tasks in the list. */
  get visible(): readonly Task[] {
    return this.stops.flatMap((stop) =>
      stop.kind === "task" ? [stop.task] : [],
    );
  }

  /** The title of the selected task. */
  get selected(): string | null {
    return this.ws.state.task.get(this.selectedId ?? "")?.title ?? null;
  }

  /** The titles in the list, in order. */
  get titles(): readonly string[] {
    return this.visible.map(({ title }) => title);
  }

  /** What the keys have to do with, as it is now. */
  scope(): KeyScope {
    const { visible } = this;
    const { state } = this.ws;
    return {
      pointing: this.pointing,
      view: this.view,
      stops: this.stops,
      visible,
      selected: MarkedTasks.selected(
        this.selectedId,
        visible,
        this.openId,
        state,
      ),
      marked: MarkedTasks.among(visible, this.marks),
      clearMarks: () => {
        this.marks = MarkedTasks.none;
      },
      controller: this.controller,
      openId: this.openId,
      setAsText: (id) => {
        this.editedAsText.push(id);
      },
    };
  }

  /** Select a task by its title. */
  select(title: string): this {
    this.selectedId = this.ws.task(title).id;
    return this;
  }

  /** Mark tasks by their titles. */
  mark(...titles: readonly string[]): this {
    this.marks = new Set(titles.map((title) => this.ws.task(title).id));
    return this;
  }

  /** Move the mouse onto a task's row. */
  pointAt(title: string): this {
    const row = this.row(title);
    row.addEventListener(
      "pointermove",
      (event) => {
        this.pointing.follow(event);
      },
      { once: true },
    );
    const move = new MouseEvent("pointermove", { clientX: 5, clientY: 5 });
    Object.defineProperty(move, "pointerType", { value: "mouse" });
    row.dispatchEvent(move);
    return this;
  }

  /** The row of a task in the list. */
  row(title: string): HTMLElement {
    return Screen.#found(`.view [data-task-id="${this.ws.task(title).id}"]`);
  }

  /** Put the focus on a section's heading. */
  focusHeading(name: string): this {
    const id = [...this.ws.state.section.values()].find(
      (section) => section.name === name,
    )?.id;
    Screen.#found(`[data-heading-stop="${id ?? ""}"]`).focus();
    return this;
  }

  /** What has the focus: a heading's or a field's name, or else its tag. */
  get focused(): string | undefined {
    const at = this.#page.activeElement;
    return at instanceof HTMLElement
      ? (at.dataset["name"] ?? at.tagName.toLowerCase())
      : undefined;
  }

  /** Draw the page again, as after a change. */
  draw(): void {
    const task = this.ws.state.task.get(this.openId ?? "");
    document.body.innerHTML = `
      <main class="view">
        <div class="view-actions">
          <div data-menu="more"><button data-name="more" aria-expanded="true"></button></div>
        </div>
        <ul>${this.stops.map((stop) => Screen.#htmlOf(stop)).join("")}</ul>
      </main>
      ${
        this.work?.kind === "field" && this.work.field === "due"
          ? `<div class="row-field"><div class="menu" data-field="due"><button aria-expanded="true"></button>
          <div class="menu-card"><button data-name="first choice"></button></div></div></div>`
          : ""
      }
      ${
        task === undefined
          ? ""
          : `<aside class="panel" data-open-task="${task.id}">
        <div data-menu="task"><button data-name="task menu" aria-expanded="true"></button></div>
        <textarea data-field="title" data-name="title"></textarea>
        <div data-field="due"><button data-name="due" aria-expanded="false"></button>
          <div class="menu-card"><button data-name="first choice"></button></div></div>
        <form class="panel-line"><textarea class="capture-input" data-name="line"></textarea></form>
      </aside>`
      }`;
  }

  /** A heading or a row of the list. */
  static #htmlOf(stop: Stop): string {
    if (stop.kind === "task") {
      const { id, title } = stop.task;
      return `<li class="task" data-task-id="${id}" data-in="list">
        <button class="task-body" data-name="${title}"></button></li>`;
    }
    if (stop.kind === "add") {
      return `<li data-add-stop="${stop.key}" data-name="add" tabindex="-1">
        <div class="add-line"><form class="capture"><div class="capture-field"><div class="capture-text">
        <textarea class="capture-input" data-name="new task"></textarea></div></div></form></div></li>`;
    }
    const { key, title } = stop.group;
    return `<li data-heading-stop="${key}" data-name="${title ?? ""}" tabindex="-1">
      <button class="heading-name"></button></li>`;
  }

  /** Something on the page that has to be there. */
  static #found(selector: string): HTMLElement {
    const found = document.querySelector<HTMLElement>(selector);
    if (found === null) {
      throw new Error(`Nothing on the page is ${selector}`);
    }
    return found;
  }

  /** Apply commands, and draw what came of them. */
  #run(commands: readonly Command[], label: string | null): boolean {
    this.ws.run(commands);
    this.said.push(label);
    this.draw();
    return true;
  }
}
