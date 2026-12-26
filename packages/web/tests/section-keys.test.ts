/** @file Tests for what the arrow keys stop at in a list. */

import { describe, expect, it } from "vitest";

import { stopsIn } from "../src/ui/section-keys.js";
import {
  addSection,
  newTask,
  resolveView,
  toggleFold,
} from "../src/workspace/index.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** The Inbox with a loose task and two sections, one of them empty. */
function sail(): Workspace {
  const ws = new Workspace();
  const inbox = ws.projectId("Inbox");
  ws.run(addSection(ws.context(), inbox, "Jibs"));
  ws.run(addSection(ws.context(), inbox, "Spare"));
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

/** The stops by name. */
function names(ws: Workspace, layout: "list" | "board" | "table"): string[] {
  const { state, now } = ws.context();
  const view = resolveView(state, { kind: "builtin", id: "inbox" }, now);
  return stopsIn(view, state, layout).map((stop) =>
    stop.kind === "task"
      ? stop.task.title
      : `/${state.section.get(stop.id)?.name ?? ""}`,
  );
}

describe("stopsIn", () => {
  it("stops at each section before its tasks, empty ones too", () => {
    expect(names(sail(), "list")).toEqual([
      "Sweep",
      "/Jibs",
      "Patch",
      "/Spare",
    ]);
  });

  it("leaves out what a table does not show", () => {
    expect(names(sail(), "table")).toEqual(["Sweep", "/Jibs", "Patch"]);
  });

  it("passes over folded tasks", () => {
    const ws = sail();
    const id =
      [...ws.state.section.values()].find(({ name }) => name === "Jibs")?.id ??
      "";
    ws.run(toggleFold(ws.context(), "section", id));
    expect(names(ws, "list")).toEqual(["Sweep", "/Jibs", "/Spare"]);
  });
});
