/** @file Tests for moving tasks by hand: drops into groups and keyboard moves. */

import { describe, expect, it } from "vitest";

import {
  actionFor,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  arrange,
  DEFAULT_DISPLAY,
  dropTask,
  dropTasks,
  dueOn,
  indent,
  ReadingContexts,
  moveByOne,
  outdent,
  Placing,
  resolveView,
  type ResolvedView,
  type TaskGroup,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** A Home project with tasks A, B, C and a Later section. */
function seeded(): { ws: Workspace; projectId: string } {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  const projectId = ws.projectId("Home");
  ws.run(new ProjectActions(ws.context()).addSection(projectId, "Later"));
  for (const title of ["A", "B", "C"]) {
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft(title), {
        ...NO_DEFAULTS,
        projectId,
      }),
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
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["C", "A", "B"]);
    view = home(ws, projectId);
    const later = view.groups[1];
    if (later === undefined) {
      throw new Error("No Later section");
    }
    ws.run(dropTask(ws.context(), ws.task("A"), loose, later, null));
    expect(outline(home(ws, projectId))).toStrictEqual([["C", "B"], ["A"]]);
  });

  it("drops beside a sub-task as its sibling", () => {
    const { ws, projectId } = seeded();
    ws.run(indent(ws.context(), ws.task("B")));
    const loose = group(home(ws, projectId), "none");
    ws.run(dropTask(ws.context(), ws.task("C"), loose, loose, ws.task("B").id));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["A", "  C", "  B"]);
  });

  it("ignores a drop on itself or into a group that stands for nothing", () => {
    const { ws, projectId } = seeded();
    const loose = group(home(ws, projectId), "none");
    expect(
      dropTask(ws.context(), ws.task("A"), loose, loose, ws.task("A").id),
    ).toStrictEqual([]);
    expect(
      dropTask(
        ws.context(),
        ws.task("A"),
        loose,
        { key: "x", title: null, sectionId: null, nodes: [] },
        null,
      ),
    ).toStrictEqual([]);
  });

  it("applies a day, priority, project, or label from the group", () => {
    const { ws, projectId } = seeded();
    ws.run(new ProjectActions(ws.context()).add("Work", null));
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("D @calls"), NO_DEFAULTS),
    );
    const options = {
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    };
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
    expect(ws.task("D").labels).toStrictEqual(["errands"]);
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
    expect(ws.task("D").labels).toStrictEqual([]);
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
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Run every mon 7am"),
        NO_DEFAULTS,
      ),
    );
    const task = ws.task("Run");
    ws.run(dueOn(ws.context(), task, "2027-02-01"));
    expect(ws.task("Run").due).toMatchObject({
      date: "2027-02-01",
      time: "07:00",
      text: "every mon 7am",
    });
    expect(dueOn(ws.context(), ws.task("Run"), "2027-02-01")).toStrictEqual([]);
    ws.run(dueOn(ws.context(), ws.task("Run"), null));
    expect(ws.task("Run").due).toBeNull();
  });
});

describe("keyboard moves", () => {
  it("moves a task up and down and stops at the ends", () => {
    const { ws, projectId } = seeded();
    ws.run(moveByOne(ws.context(), ws.task("B"), -1));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["B", "A", "C"]);
    expect(moveByOne(ws.context(), ws.task("B"), -1)).toStrictEqual([]);
    ws.run(moveByOne(ws.context(), ws.task("B"), 1));
    ws.run(moveByOne(ws.context(), ws.task("B"), 1));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["A", "C", "B"]);
    expect(moveByOne(ws.context(), ws.task("B"), 1)).toStrictEqual([]);
    ws.run(moveByOne(ws.context(), ws.task("A"), 1));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["C", "A", "B"]);
  });

  it("lands between tasks that two devices gave the same order", () => {
    const { ws, projectId } = seeded();
    const { order } = ws.task("A");
    ws.run(new TaskActions(ws.context()).update(ws.task("B"), { order }));
    const spot = { projectId, sectionId: null, parentId: null };
    ws.run(
      new Placing(ws.context()).placeAt(ws.task("C"), spot, ws.task("B").id),
    );
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["A", "C", "B"]);
  });

  it("takes sub-tasks along to another section", () => {
    const { ws, projectId } = seeded();
    ws.run(indent(ws.context(), ws.task("B")));
    const sectionId = [...ws.state.section.keys()][0] ?? null;
    const spot = { projectId, sectionId, parentId: null };
    ws.run(new Placing(ws.context()).placeAt(ws.task("A"), spot, null));
    expect(ws.task("B")).toMatchObject({
      sectionId,
      parentId: ws.task("A").id,
    });
  });

  it("indents under the task above and outdents to just after the parent", () => {
    const { ws, projectId } = seeded();
    expect(indent(ws.context(), ws.task("A"))).toStrictEqual([]);
    ws.run(indent(ws.context(), ws.task("B")));
    ws.run(indent(ws.context(), ws.task("C")));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["A", "  B", "  C"]);
    ws.run(outdent(ws.context(), ws.task("B")));
    expect(outline(home(ws, projectId))[0]).toStrictEqual(["A", "  C", "B"]);
    expect(outdent(ws.context(), ws.task("A"))).toStrictEqual([]);
  });

  it("maps Ctrl with an arrow to a move, and leaves Alt to the browser", () => {
    const ctrl = (key: string, alt = false): ReturnType<typeof actionFor> =>
      actionFor({ key, ctrl: true, alt }, false);
    expect(ctrl("ArrowUp")).toBe("moveUp");
    expect(ctrl("ArrowDown")).toBe("moveDown");
    expect(ctrl("ArrowRight")).toBe("indent");
    expect(ctrl("ArrowLeft")).toBe("outdent");
    expect(ctrl("ArrowUp", true)).toBeNull();
    expect(
      actionFor({ key: "ArrowLeft", ctrl: false, alt: true }, false),
    ).toBeNull();
  });
});

describe("dropTasks", () => {
  /** Drop tasks of Home's loose group, by title, before another or last. */
  function drop(
    titles: readonly string[],
    key: "loose" | "later",
    before: string | null,
  ): string[][] {
    const { ws, projectId } = seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("D"), {
        ...NO_DEFAULTS,
        projectId,
      }),
    );
    const { groups } = home(ws, projectId);
    const [from, later] = groups;
    const to = key === "loose" ? from : later;
    if (to === undefined) {
      throw new Error("No such group");
    }
    ws.run(
      dropTasks(
        ws.context(),
        titles.map((title) => ({ task: ws.task(title), from })),
        to,
        before === null ? null : ws.task(before).id,
      ),
    );
    return outline(home(ws, projectId));
  }

  it.each([
    [["C", "D"], "loose", "A", [["C", "D", "A", "B"], []]],
    [["A", "C"], "loose", "D", [["B", "A", "C", "D"], []]],
    [["A", "B"], "loose", "B", [["A", "B", "C", "D"], []]],
    [["A", "D"], "loose", null, [["B", "C", "A", "D"], []]],
    [
      ["B", "D"],
      "later",
      null,
      [
        ["A", "C"],
        ["B", "D"],
      ],
    ],
  ] as const)("moves %j to %s before %s", (titles, key, before, expected) => {
    expect(drop(titles, key, before)).toStrictEqual(expected);
  });

  it("takes sub-tasks along with their parents, and never into themselves", () => {
    const { ws, projectId } = seeded();
    ws.run(indent(ws.context(), ws.task("B")));
    const [from, later] = home(ws, projectId).groups;
    if (from === undefined || later === undefined) {
      throw new Error("No such group");
    }
    const dragged = ["A", "B"].map((title) => ({ task: ws.task(title), from }));
    expect(
      dropTasks(ws.context(), dragged, from, ws.task("B").id),
    ).toStrictEqual([]);
    ws.run(dropTasks(ws.context(), dragged, later, null));
    expect(outline(home(ws, projectId))).toStrictEqual([["C"], ["A", "  B"]]);
  });

  it("gives many tasks dropped in one narrow place keys that can be saved", () => {
    const { ws, projectId } = seeded();
    const titles = Array.from({ length: 300 }, (_, n) => `T${String(n)}`);
    for (const title of titles) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), {
          ...NO_DEFAULTS,
          projectId,
        }),
      );
    }
    const [from] = home(ws, projectId).groups;
    if (from === undefined) {
      throw new Error("No such group");
    }
    ws.run(
      dropTasks(
        ws.context(),
        titles.map((title) => ({ task: ws.task(title), from })),
        from,
        ws.task("B").id,
      ),
    );
    expect(outline(home(ws, projectId))[0]).toStrictEqual([
      "A",
      ...titles,
      "B",
      "C",
    ]);
    expect(
      Math.max(...titles.map((title) => ws.task(title).order.length)),
    ).toBeLessThan(20);
  });

  it("gives many tasks with the same key new ones that can be saved", () => {
    const { ws, projectId } = seeded();
    const titles = Array.from({ length: 300 }, (_, n) => `T${String(n)}`);
    for (const title of titles) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), {
          ...NO_DEFAULTS,
          projectId,
        }),
      );
      ws.run(
        new TaskActions(ws.context()).update(ws.task(title), { order: "V" }),
      );
    }
    ws.run(new TaskActions(ws.context()).update(ws.task("A"), { order: "V" }));
    ws.run(new TaskActions(ws.context()).update(ws.task("C"), { order: "V1" }));
    const [from] = home(ws, projectId).groups;
    const tied = from?.nodes.filter(({ task }) => task.order === "V") ?? [];
    const second = tied[1]?.task.id;
    if (from === undefined || second === undefined) {
      throw new Error("No tied tasks");
    }
    ws.run(
      dropTasks(ws.context(), [{ task: ws.task("B"), from }], from, second),
    );
    const orders = [...ws.state.task.values()].map((task) => task.order);
    expect(Math.max(...orders.map((order) => order.length))).toBeLessThan(20);
    expect(outline(home(ws, projectId))[0]?.[1]).toBe("B");
  });
});
