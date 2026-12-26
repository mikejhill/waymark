/** @file Tests for what the arrow keys stop at in a list. */

import { describe, expect, it } from "vitest";

import { stopsIn } from "../src/ui/section-keys.ts";
import {
  ProjectActions,
  foldAway,
  foldGroup,
  newTask,
  resolveView,
  type ResolvedView,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** The Inbox with a loose task and two sections, one of them empty. */
function sail(): Workspace {
  const ws = new Workspace();
  const inbox = ws.projectId("Inbox");
  ws.run(new ProjectActions(ws.context()).addSection(inbox, "Jibs"));
  ws.run(new ProjectActions(ws.context()).addSection(inbox, "Spare"));
  for (const line of ["Sweep", "Patch /Jibs"]) {
    ws.run(
      newTask(ws.context(), ws.draft(line), NO_DEFAULTS, {
        description: "",
        picks: {},
        subTasks: [],
      }),
    );
  }
  return ws;
}

/** The Inbox as a list shows it. */
function inboxOf(ws: Workspace): ResolvedView {
  const { state, now } = ws.context();
  return foldAway(
    resolveView(state, { kind: "builtin", id: "inbox" }, now),
    state,
    "inbox",
  );
}

/** The stops by name. */
function names(ws: Workspace, layout: "list" | "board" | "table"): string[] {
  return stopsIn(inboxOf(ws), layout).map((stop) =>
    stop.kind === "task"
      ? stop.task.title
      : `/${stop.group.title ?? "No Section"}`,
  );
}

describe("stopsIn", () => {
  it("stops at each heading before its tasks, empty ones too", () => {
    expect(names(sail(), "list")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "Patch",
      "/Spare",
    ]);
  });

  it("leaves out what a table does not show", () => {
    expect(names(sail(), "table")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "Patch",
    ]);
  });

  it("passes over folded tasks", () => {
    const ws = sail();
    const jibs = inboxOf(ws).groups.filter(({ title }) => title === "Jibs");
    ws.run(jibs.flatMap((group) => foldGroup(ws.context(), group, true)));
    expect(names(ws, "list")).toStrictEqual([
      "/No Section",
      "Sweep",
      "/Jibs",
      "/Spare",
    ]);
  });
});
