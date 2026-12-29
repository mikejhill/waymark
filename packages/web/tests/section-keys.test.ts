/** @file Tests for what the arrow keys stop at in a list. */

import { describe, expect, it } from "vitest";

import { ListStops } from "../src/ui/list-stops.ts";
import {
  ProjectActions,
  Folds,
  FoldActions,
  NewTasks,
  ViewResolver,
  type ResolvedView,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace with sections, and reads its stops. */
class Sail {
  /** The Inbox with a loose task and two sections, one of them empty. */
  static sail(): Workspace {
    const ws = new Workspace();
    const inbox = ws.projectId("Inbox");
    ws.run(new ProjectActions(ws.context()).addSection(inbox, "Jibs"));
    ws.run(new ProjectActions(ws.context()).addSection(inbox, "Spare"));
    for (const line of ["Sweep", "Patch /Jibs"]) {
      ws.run(
        new NewTasks(ws.context()).add(ws.draft(line), Workspaces.noDefaults, {
          description: "",
          picks: {},
          subTasks: [],
        }),
      );
    }
    return ws;
  }

  /** The Inbox as a list shows it. */
  static inboxOf(ws: Workspace): ResolvedView {
    const { state, now } = ws.context();
    return new Folds(state).hide(
      new ViewResolver(state).resolve({ kind: "builtin", id: "inbox" }, now),
      "inbox",
    );
  }

  /** The stops by name. */
  static names(ws: Workspace, layout: "list" | "board" | "table"): string[] {
    return ListStops.of(Sail.inboxOf(ws), layout).map((stop) =>
      stop.kind === "task"
        ? stop.task.title
        : stop.kind === "add"
          ? "+"
          : `/${stop.group.title ?? "No Section"}`,
    );
  }
}

describe("stopsIn", () => {
  it("stops at each heading before its tasks, empty ones too", () => {
    expect(Sail.names(Sail.sail(), "list")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "Patch",
      "/Spare",
    ]);
  });

  it("leaves out what a table does not show", () => {
    expect(Sail.names(Sail.sail(), "table")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "Patch",
    ]);
  });

  it("passes over folded tasks", () => {
    const ws = Sail.sail();
    const jibs = Sail.inboxOf(ws).groups.filter(
      ({ title }) => title === "Jibs",
    );
    ws.run(
      jibs.flatMap((group) =>
        new FoldActions(ws.context()).foldGroup(group, true),
      ),
    );
    expect(Sail.names(ws, "list")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "/Spare",
    ]);
  });
});
