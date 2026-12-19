/** @file Tests for moving tasks by hand: drops into groups and keyboard moves. */

import { describe, expect, it } from "vitest";

import {
  actionFor,
  addProject,
  addSection,
  addTask,
  arrange,
  DEFAULT_DISPLAY,
  dropTask,
  dueOn,
  indent,
  localDate,
  moveByOne,
  outdent,
  placeAt,
  updateTask,
  resolveView,
  type ResolvedView,
  type TaskGroup,
} from "../src/workspace/index.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** A Home project with tasks A, B, C and a Later section. */
function seeded(): { ws: Workspace; projectId: string } {
  const ws = new Workspace();
  ws.run(addProject(ws.context(), "Home", null));
  const projectId = ws.projectId("Home");
  ws.run(addSection(ws.context(), projectId, "Later"));
  for (const title of ["A", "B", "C"]) {
    ws.run(
      addTask(ws.context(), ws.draft(title), { ...NO_DEFAULTS, projectId }),
    );
  }
  return { ws, projectId };
}

/** The project view. */
function home(ws: Workspace, projectId: string): ResolvedView {
  return resolveView(ws.state, { kind: "project", id: projectId }, ws.now);
}

/** Each group's titles, as "title" or "  title" for sub-tasks. */
function outline(view: ResolvedView): string[][] {
  return view.groups.map((group) =>
    group.nodes.map((node) => `${"  ".repeat(node.depth)}${node.task.title}`),
  );
}

/** A group by key. */
function group(view: ResolvedView, key: string): TaskGroup {
  const found = view.groups.find((candidate) => candidate.key === key);
  if (found === undefined) {
    throw new Error(`No group ${key}`);
  }
  return found;
}

describe("dropTask", () => {
  it("reorders within a section and moves into another section", () => {
    const { ws, projectId } = seeded();
    let view = home(ws, projectId);
    const loose = group(view, "none");
    ws.run(dropTask(ws.context(), ws.task("C"), loose, loose, ws.task("A").id));
    expect(outline(home(ws, projectId))[0]).toEqual(["C", "A", "B"]);
    view = home(ws, projectId);
    const later = view.groups[1];
    if (later === undefined) {
      throw new Error("No Later section");
    }
    ws.run(dropTask(ws.context(), ws.task("A"), loose, later, null));
    expect(outline(home(ws, projectId))).toEqual([["C", "B"], ["A"]]);
  });

  it("drops beside a sub-task as its sibling", () => {
    const { ws, projectId } = seeded();
    ws.run(indent(ws.context(), ws.task("B")));
    const loose = group(home(ws, projectId), "none");
    ws.run(dropTask(ws.context(), ws.task("C"), loose, loose, ws.task("B").id));
    expect(outline(home(ws, projectId))[0]).toEqual(["A", "  C", "  B"]);
  });

  it("ignores a drop on itself or into a group that stands for nothing", () => {
    const { ws, projectId } = seeded();
    const loose = group(home(ws, projectId), "none");
    expect(
      dropTask(ws.context(), ws.task("A"), loose, loose, ws.task("A").id),
    ).toEqual([]);
    expect(
      dropTask(
        ws.context(),
        ws.task("A"),
        loose,
        { key: "x", title: null, sectionId: null, nodes: [] },
        null,
      ),
    ).toEqual([]);
  });

  it("applies a day, priority, project, or label from the group", () => {
    const { ws, projectId } = seeded();
    ws.run(addProject(ws.context(), "Work", null));
    ws.run(addTask(ws.context(), ws.draft("D @calls"), NO_DEFAULTS));
    const options = { state: ws.state, today: localDate(ws.now) };
    const by = (grouping: "priority" | "project" | "label"): ResolvedView =>
      arrange(
        resolveView(ws.state, { kind: "builtin", id: "inbox" }, ws.now),
        { ...DEFAULT_DISPLAY, grouping },
        [],
        options,
      );
    const p4 = group(by("priority"), "p4");
    ws.run(
      dropTask(
        ws.context(),
        ws.task("A"),
        undefined,
        {
          ...p4,
          drop: { kind: "priority", priority: 1 },
        },
        null,
      ),
    );
    expect(ws.task("A").priority).toBe(1);
    const work = ws.projectId("Work");
    ws.run(
      dropTask(
        ws.context(),
        ws.task("A"),
        undefined,
        {
          ...p4,
          drop: { kind: "project", projectId: work },
        },
        null,
      ),
    );
    expect(ws.task("A").projectId).toBe(work);
    const calls = group(by("label"), "@calls");
    ws.run(
      dropTask(
        ws.context(),
        ws.task("D"),
        calls,
        {
          ...calls,
          drop: { kind: "label", label: "errands" },
        },
        null,
      ),
    );
    expect(ws.task("D").labels).toEqual(["errands"]);
    ws.run(
      dropTask(
        ws.context(),
        ws.task("D"),
        calls,
        {
          ...calls,
          drop: { kind: "label", label: null },
        },
        null,
      ),
    );
    expect(ws.task("D").labels).toEqual([]);
    ws.run(
      dropTask(
        ws.context(),
        ws.task("B"),
        undefined,
        {
          ...p4,
          drop: { kind: "date", date: "2027-01-04" },
        },
        null,
      ),
    );
    expect(ws.task("B").due?.date).toBe("2027-01-04");
    expect(projectId).not.toBe(work);
  });
});

describe("dueOn", () => {
  it("keeps the time and repeat of a due date and clears it with null", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Run every mon 7am"), NO_DEFAULTS));
    const task = ws.task("Run");
    ws.run(dueOn(ws.context(), task, "2027-02-01"));
    expect(ws.task("Run").due).toMatchObject({
      date: "2027-02-01",
      time: "07:00",
      text: "every mon 7am",
    });
    expect(dueOn(ws.context(), ws.task("Run"), "2027-02-01")).toEqual([]);
    ws.run(dueOn(ws.context(), ws.task("Run"), null));
    expect(ws.task("Run").due).toBeNull();
  });
});

describe("keyboard moves", () => {
  it("moves a task up and down and stops at the ends", () => {
    const { ws, projectId } = seeded();
    ws.run(moveByOne(ws.context(), ws.task("B"), -1));
    expect(outline(home(ws, projectId))[0]).toEqual(["B", "A", "C"]);
    expect(moveByOne(ws.context(), ws.task("B"), -1)).toEqual([]);
    ws.run(moveByOne(ws.context(), ws.task("B"), 1));
    ws.run(moveByOne(ws.context(), ws.task("B"), 1));
    expect(outline(home(ws, projectId))[0]).toEqual(["A", "C", "B"]);
    expect(moveByOne(ws.context(), ws.task("B"), 1)).toEqual([]);
    ws.run(moveByOne(ws.context(), ws.task("A"), 1));
    expect(outline(home(ws, projectId))[0]).toEqual(["C", "A", "B"]);
  });

  it("lands between tasks that two devices gave the same order", () => {
    const { ws, projectId } = seeded();
    const { order } = ws.task("A");
    ws.run(updateTask(ws.context(), ws.task("B"), { order }));
    const spot = { projectId, sectionId: null, parentId: null };
    ws.run(placeAt(ws.context(), ws.task("C"), spot, ws.task("B").id));
    expect(outline(home(ws, projectId))[0]).toEqual(["A", "C", "B"]);
  });

  it("takes sub-tasks along to another section", () => {
    const { ws, projectId } = seeded();
    ws.run(indent(ws.context(), ws.task("B")));
    const sectionId = [...ws.state.section.keys()][0] ?? null;
    const spot = { projectId, sectionId, parentId: null };
    ws.run(placeAt(ws.context(), ws.task("A"), spot, null));
    expect(ws.task("B")).toMatchObject({
      sectionId,
      parentId: ws.task("A").id,
    });
  });

  it("indents under the task above and outdents to just after the parent", () => {
    const { ws, projectId } = seeded();
    expect(indent(ws.context(), ws.task("A"))).toEqual([]);
    ws.run(indent(ws.context(), ws.task("B")));
    ws.run(indent(ws.context(), ws.task("C")));
    expect(outline(home(ws, projectId))[0]).toEqual(["A", "  B", "  C"]);
    ws.run(outdent(ws.context(), ws.task("B")));
    expect(outline(home(ws, projectId))[0]).toEqual(["A", "  C", "B"]);
    expect(outdent(ws.context(), ws.task("A"))).toEqual([]);
  });

  it("maps Alt with an arrow to a move", () => {
    const alt = (key: string): ReturnType<typeof actionFor> =>
      actionFor({ key, ctrl: false, alt: true }, false);
    expect(alt("ArrowUp")).toBe("moveUp");
    expect(alt("ArrowDown")).toBe("moveDown");
    expect(alt("ArrowRight")).toBe("indent");
    expect(alt("ArrowLeft")).toBe("outdent");
    expect(alt("x")).toBeNull();
    expect(
      actionFor({ key: "ArrowUp", ctrl: true, alt: true }, false),
    ).toBeNull();
  });
});
