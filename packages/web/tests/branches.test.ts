/** @file Tests for the sub-tasks shown under the tasks that a list finds. */

import { describe, expect, it } from "vitest";

import {
  Arranger,
  Branches,
  DEFAULT_DISPLAY,
  EntityActions,
  FoldActions,
  ReadingContexts,
  TaskActions,
  TaskLineActions,
  ViewResolver,
  Views,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspace, Workspaces } from "./workspace-fixtures.ts";

/** Builds tasks with sub-tasks, and reads lists of them. */
class Grove {
  static readonly today: ViewRef = { kind: "builtin", id: "today" };

  /** A workspace with these tasks: a line, and the title of the task it is under. */
  static of(...lines: readonly (readonly [string, string?])[]): Workspace {
    const ws = new Workspace();
    for (const [line] of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    // Once all are there, so that they keep the order they were written in.
    const ids = [...ws.state.task.keys()];
    for (const [index, [, parent]] of lines.entries()) {
      if (parent !== undefined) {
        ws.run([
          new EntityActions(ws.context()).update({
            kind: "task",
            id: ids[index] ?? "",
            changes: { parentId: ws.task(parent).id },
          }),
        ]);
      }
    }
    return ws;
  }

  /** A view with its sub-tasks. */
  static view(ws: Workspace, ref: ViewRef = Grove.today): ResolvedView {
    return Branches.shown(
      new ViewResolver(ws.state).resolve(ref, ws.now),
      ref,
      ws.state,
    );
  }

  /** The rows of each group, set in by a dash for each level, with a mark on those that can be folded. */
  static rows(ws: Workspace, ref?: ViewRef): string[][] {
    return Grove.view(ws, ref).groups.map(({ nodes }) =>
      nodes.map(
        ({ task, depth, isParent }) =>
          `${"-".repeat(depth)}${task.title}${isParent === true ? " +" : ""}`,
      ),
    );
  }
}

describe("sub-tasks in a list that finds tasks", () => {
  it("stand under their task, however deep, without counting", () => {
    const ws = Grove.of(
      ["Build today"],
      ["Walls", "Build"],
      ["Paint", "Walls"],
      ["Roof", "Build"],
    );

    const view = Grove.view(ws);

    expect(Grove.rows(ws)).toStrictEqual([
      ["Build +", "-Walls +", "--Paint", "-Roof"],
    ]);
    expect(Views.countOf(view.groups)).toBe(1);
    // What is done to all the view is about leaves them alone.
    expect(Arranger.tasksOf(view).map(({ title }) => title)).toStrictEqual([
      "Build",
    ]);
  });

  it("go away when they are completed or deleted", () => {
    const ws = Grove.of(["Build today"], ["Walls", "Build"], ["Roof", "Build"]);
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Walls")));
    ws.run(new EntityActions(ws.context()).trash("task", ws.task("Roof").id));

    expect(Grove.rows(ws)).toStrictEqual([["Build"]]);
  });

  it("are folded with their task, but for those the list finds itself", () => {
    const ws = Grove.of(
      ["Build today"],
      ["Walls", "Build"],
      ["Paint today", "Walls"],
      ["Roof", "Build"],
    );
    ws.run(new FoldActions(ws.context()).foldTask(ws.task("Build").id, true));

    expect(Grove.rows(ws)).toStrictEqual([["Build +", "-Paint"]]);
  });

  it("stay in the group they are found in, and are not repeated in another", () => {
    const ws = Grove.of(["Build today"], ["Walls yesterday", "Build"]);

    expect(Grove.rows(ws)).toStrictEqual([["Walls"], ["Build"]]);
  });

  it("bring their task up to where the most urgent of them is", () => {
    const ws = Grove.of(
      ["Build today"],
      ["Call today p2"],
      ["Walls today p1", "Build"],
    );

    expect(Grove.rows(ws)).toStrictEqual([["Build", "-Walls", "Call"]]);
  });

  it("have the order of the list, also a chosen one", () => {
    const ws = Grove.of(
      ["Build today"],
      ["Zebra today p3", "Build"],
      ["Apple today p2", "Build"],
      ["Mango", "Build"],
    );
    const view = new ViewResolver(ws.state).resolve(Grove.today, ws.now);
    const under = (changes: Partial<ResolvedView>): string[] =>
      Branches.shown({ ...view, ...changes }, Grove.today, ws.state)
        .groups.flatMap(({ nodes }) => nodes)
        .filter(({ depth }) => depth > 0)
        .map(({ task }) => task.title);

    expect(under({})).toStrictEqual(["Apple", "Zebra", "Mango"]);
    expect(under({ order: "name" })).toStrictEqual(["Apple", "Mango", "Zebra"]);
    expect(under({ order: "name", reversed: true })).toStrictEqual([
      "Zebra",
      "Mango",
      "Apple",
    ]);
  });

  it("go by their time under a day, as the tasks of the list do", () => {
    const ws = Grove.of(
      ["Build today @site"],
      ["Paint today 3pm p1 @site", "Build"],
      ["Sweep today 9am @site", "Build"],
    );
    const ref: ViewRef = { kind: "label", name: "site" };
    const titles = (grouping: "none" | "date"): string[] =>
      Branches.shown(
        new Arranger({
          state: ws.state,
          today: new ReadingContexts(ws.state).localDate(ws.now),
        }).arrange(
          new ViewResolver(ws.state).resolve(ref, ws.now),
          { ...DEFAULT_DISPLAY, grouping },
          [],
        ),
        ref,
        ws.state,
      )
        .groups.flatMap(({ nodes }) => nodes)
        .filter(({ depth }) => depth > 0)
        .map(({ task }) => task.title);

    expect(titles("none")).toStrictEqual(["Paint", "Sweep"]);
    expect(titles("date")).toStrictEqual(["Sweep", "Paint"]);
  });

  it("show in labels and searches, and change nothing in a project", () => {
    const ws = Grove.of(["Build @yard"], ["Walls", "Build"]);

    expect(Grove.rows(ws, { kind: "label", name: "yard" })).toStrictEqual([
      ["Build +", "-Walls"],
    ]);
    expect(Grove.rows(ws, { kind: "query", query: "@yard" })).toStrictEqual([
      ["Build +", "-Walls"],
    ]);
    const inbox: ViewRef = { kind: "builtin", id: "inbox" };
    expect(Grove.view(ws, inbox)).toStrictEqual(
      new ViewResolver(ws.state).resolve(inbox, ws.now),
    );
  });
});
