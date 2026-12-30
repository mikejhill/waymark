/** @file Tests for moving tasks by hand: drops into groups and keyboard moves. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import {
  Shortcuts,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  Arranger,
  DEFAULT_DISPLAY,
  DropActions,
  MoveActions,
  ReadingContexts,
  Placing,
  ViewResolver,
  type ResolvedView,
  type TaskGroup,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a project, and reads the order in it. */
class Moved {
  /** A Home project with tasks A, B, C and a Later section. */
  static seeded(): { ws: Workspace; projectId: string } {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    const projectId = ws.projectId("Home");
    ws.run(new ProjectActions(ws.context()).addSection(projectId, "Later"));
    for (const title of ["A", "B", "C"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), {
          ...Workspaces.noDefaults,
          projectId,
        }),
      );
    }
    return { ws, projectId };
  }

  /** The project view. */
  static home(ws: Workspace, projectId: string): ResolvedView {
    return new ViewResolver(ws.state).resolve(
      { kind: "project", id: projectId },
      ws.now,
    );
  }

  /** Each group's titles, as "title" or "  title" for sub-tasks. */
  static outline(view: ResolvedView): string[][] {
    return view.groups.map((group) =>
      group.nodes.map((node) => `${"  ".repeat(node.depth)}${node.task.title}`),
    );
  }

  /** A group by key. */
  static group(view: ResolvedView, key: string): TaskGroup {
    const found = view.groups.find((candidate) => candidate.key === key);
    if (found === undefined) {
      throw new Error(`No group ${key}`);
    }
    return found;
  }
}

describe("dropTask", () => {
  it("reorders within a section and moves into another section", () => {
    const { ws, projectId } = Moved.seeded();
    let view = Moved.home(ws, projectId);
    const loose = Moved.group(view, "none");
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("C"),
        loose,
        loose,
        ws.task("A").id,
      ),
    );
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "C",
      "A",
      "B",
    ]);
    view = Moved.home(ws, projectId);
    const later = view.groups[1];
    assert.ok(later !== undefined, "No Later section");
    ws.run(new DropActions(ws.context()).one(ws.task("A"), loose, later, null));
    expect(Moved.outline(Moved.home(ws, projectId))).toStrictEqual([
      ["C", "B"],
      ["A"],
    ]);
  });

  it("drops beside a sub-task as its sibling", () => {
    const { ws, projectId } = Moved.seeded();
    ws.run(new MoveActions(ws.context()).indent(ws.task("B")));
    const loose = Moved.group(Moved.home(ws, projectId), "none");
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("C"),
        loose,
        loose,
        ws.task("B").id,
      ),
    );
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "A",
      "  C",
      "  B",
    ]);
  });

  it("ignores a drop on itself or into a group that stands for nothing", () => {
    const { ws, projectId } = Moved.seeded();
    const loose = Moved.group(Moved.home(ws, projectId), "none");
    expect(
      new DropActions(ws.context()).one(
        ws.task("A"),
        loose,
        loose,
        ws.task("A").id,
      ),
    ).toStrictEqual([]);
    expect(
      new DropActions(ws.context()).one(
        ws.task("A"),
        loose,
        { key: "x", title: null, sectionId: null, nodes: [] },
        null,
      ),
    ).toStrictEqual([]);
  });

  it.each(["priority", "date", "label"] as const)(
    "leaves a sub-task as it is when dropped in the %s group it is in with its task",
    (grouping) => {
      const ws = new Workspace();
      for (const [line, parent] of [
        ["Paint p3", null],
        ["Sand p1 today @deck", "Paint"],
      ] as const) {
        ws.run(
          new TaskLineActions(ws.context()).add(
            ws.draft(line),
            Workspaces.noDefaults,
            parent === null ? {} : { parentId: ws.task(parent).id },
          ),
        );
      }
      const [group] = new Arranger({
        state: ws.state,
        today: new ReadingContexts(ws.state).localDate(ws.now),
      }).arrange(
        new ViewResolver(ws.state).resolve(
          { kind: "builtin", id: "inbox" },
          ws.now,
        ),
        { ...DEFAULT_DISPLAY, grouping },
        [],
      ).groups;
      assert.ok(group !== undefined, "No group");
      expect(group.nodes).toHaveLength(2);
      expect(
        new DropActions(ws.context()).one(ws.task("Sand"), group, group, null),
      ).toStrictEqual([]);
    },
  );

  it("says what a drop changed, and that a task moved only where it does", () => {
    const { ws } = Moved.seeded();
    const group = (drop: Required<TaskGroup>["drop"]): TaskGroup => ({
      key: "x",
      title: null,
      sectionId: null,
      nodes: [],
      drop,
    });
    const says = (
      drop: Required<TaskGroup>["drop"],
      count = 1,
      from?: TaskGroup,
    ): string =>
      DropActions.labelOf(
        Array.from({ length: count }, () => ({ task: ws.task("A"), from })),
        group(drop),
      );
    expect([
      says({ kind: "project", projectId: "p" }),
      says({ kind: "section", projectId: "p", sectionId: null }, 2),
      says({ kind: "priority", priority: 2 }),
      says({ kind: "date", date: null }, 3),
      says({ kind: "label", label: "calls" }),
      says({ kind: "assignee", userId: null }),
      says({ kind: "focus" }),
      says({ kind: "date", date: "2027-01-04" }, 1, group({ kind: "focus" })),
    ]).toStrictEqual([
      "Moved task",
      "Moved 2 tasks",
      "Changed priority",
      "Changed date of 3 tasks",
      "Changed labels",
      "Changed assignee",
      "Moved task",
      "Moved task",
    ]);
  });

  it("applies a day, priority, project, or label from the group", () => {
    const { ws, projectId } = Moved.seeded();
    ws.run(new ProjectActions(ws.context()).add("Work", null));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("D @calls"),
        Workspaces.noDefaults,
      ),
    );
    const options = {
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    };
    const by = (grouping: "priority" | "project" | "label"): ResolvedView =>
      new Arranger(options).arrange(
        new ViewResolver(ws.state).resolve(
          { kind: "builtin", id: "inbox" },
          ws.now,
        ),
        { ...DEFAULT_DISPLAY, grouping },
        [],
      );
    const p4 = Moved.group(by("priority"), "p4");
    ws.run(
      new DropActions(ws.context()).one(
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
      new DropActions(ws.context()).one(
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
    const calls = Moved.group(by("label"), "@calls");
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("D"),
        calls,
        {
          ...calls,
          key: "@errands",
          drop: { kind: "label", label: "errands" },
        },
        null,
      ),
    );
    expect(ws.task("D").labels).toStrictEqual(["errands"]);
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("D"),
        calls,
        {
          ...calls,
          key: "nolabel",
          drop: { kind: "label", label: null },
        },
        null,
      ),
    );
    expect(ws.task("D").labels).toStrictEqual([]);
    ws.run(
      new DropActions(ws.context()).one(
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
        Workspaces.noDefaults,
      ),
    );
    const task = ws.task("Run");
    ws.run(new DropActions(ws.context()).dueOn(task, "2027-02-01"));
    expect(ws.task("Run").due).toMatchObject({
      date: "2027-02-01",
      time: "07:00",
      text: "every mon 7am",
    });
    expect(
      new DropActions(ws.context()).dueOn(ws.task("Run"), "2027-02-01"),
    ).toStrictEqual([]);
    ws.run(new DropActions(ws.context()).dueOn(ws.task("Run"), null));
    expect(ws.task("Run").due).toBeNull();
  });
});

describe("keyboard moves", () => {
  it("moves a task up and down and stops at the ends", () => {
    const { ws, projectId } = Moved.seeded();
    ws.run(new MoveActions(ws.context()).byOne(ws.task("B"), -1));
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "B",
      "A",
      "C",
    ]);
    expect(new MoveActions(ws.context()).byOne(ws.task("B"), -1)).toStrictEqual(
      [],
    );
    ws.run(new MoveActions(ws.context()).byOne(ws.task("B"), 1));
    ws.run(new MoveActions(ws.context()).byOne(ws.task("B"), 1));
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "A",
      "C",
      "B",
    ]);
    expect(new MoveActions(ws.context()).byOne(ws.task("B"), 1)).toStrictEqual(
      [],
    );
    ws.run(new MoveActions(ws.context()).byOne(ws.task("A"), 1));
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "C",
      "A",
      "B",
    ]);
  });

  it("lands between tasks that two devices gave the same order", () => {
    const { ws, projectId } = Moved.seeded();
    const { order } = ws.task("A");
    ws.run(new TaskActions(ws.context()).update(ws.task("B"), { order }));
    const spot = { projectId, sectionId: null, parentId: null };
    ws.run(
      new Placing(ws.context()).placeAt(ws.task("C"), spot, ws.task("B").id),
    );
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "A",
      "C",
      "B",
    ]);
  });

  it("takes sub-tasks along to another section", () => {
    const { ws, projectId } = Moved.seeded();
    ws.run(new MoveActions(ws.context()).indent(ws.task("B")));
    const sectionId = [...ws.state.section.keys()][0] ?? null;
    const spot = { projectId, sectionId, parentId: null };
    ws.run(new Placing(ws.context()).placeAt(ws.task("A"), spot, null));
    expect(ws.task("B")).toMatchObject({
      sectionId,
      parentId: ws.task("A").id,
    });
  });

  it("indents under the task above and outdents to just after the parent", () => {
    const { ws, projectId } = Moved.seeded();
    expect(new MoveActions(ws.context()).indent(ws.task("A"))).toStrictEqual(
      [],
    );
    ws.run(new MoveActions(ws.context()).indent(ws.task("B")));
    ws.run(new MoveActions(ws.context()).indent(ws.task("C")));
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "A",
      "  B",
      "  C",
    ]);
    ws.run(new MoveActions(ws.context()).outdent(ws.task("B")));
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
      "A",
      "  C",
      "B",
    ]);
    expect(new MoveActions(ws.context()).outdent(ws.task("A"))).toStrictEqual(
      [],
    );
  });

  it("maps Ctrl with an arrow to a move, and leaves Alt to the browser", () => {
    const ctrl = (
      key: string,
      alt = false,
    ): ReturnType<typeof Shortcuts.actionFor> =>
      Shortcuts.actionFor({ key, ctrl: true, alt }, false);
    expect(ctrl("ArrowUp")).toBe("moveUp");
    expect(ctrl("ArrowDown")).toBe("moveDown");
    expect(ctrl("ArrowRight")).toBe("indent");
    expect(ctrl("ArrowLeft")).toBe("outdent");
    expect(ctrl("ArrowUp", true)).toBeNull();
    expect(
      Shortcuts.actionFor({ key: "ArrowLeft", ctrl: false, alt: true }, false),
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
    const { ws, projectId } = Moved.seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("D"), {
        ...Workspaces.noDefaults,
        projectId,
      }),
    );
    const { groups } = Moved.home(ws, projectId);
    const [from, later] = groups;
    const to = key === "loose" ? from : later;
    assert.ok(to !== undefined, "No such group");
    ws.run(
      new DropActions(ws.context()).all(
        titles.map((title) => ({ task: ws.task(title), from })),
        to,
        before === null ? null : ws.task(before).id,
      ),
    );
    return Moved.outline(Moved.home(ws, projectId));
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
    const { ws, projectId } = Moved.seeded();
    ws.run(new MoveActions(ws.context()).indent(ws.task("B")));
    const [from, later] = Moved.home(ws, projectId).groups;
    assert.ok(from !== undefined && later !== undefined, "No such group");
    const dragged = ["A", "B"].map((title) => ({ task: ws.task(title), from }));
    expect(
      new DropActions(ws.context()).all(dragged, from, ws.task("B").id),
    ).toStrictEqual([]);
    ws.run(new DropActions(ws.context()).all(dragged, later, null));
    expect(Moved.outline(Moved.home(ws, projectId))).toStrictEqual([
      ["C"],
      ["A", "  B"],
    ]);
  });

  it("gives many tasks dropped in one narrow place keys that can be saved", () => {
    const { ws, projectId } = Moved.seeded();
    const titles = Array.from({ length: 300 }, (_, n) => `T${String(n)}`);
    for (const title of titles) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), {
          ...Workspaces.noDefaults,
          projectId,
        }),
      );
    }
    const [from] = Moved.home(ws, projectId).groups;
    assert.ok(from !== undefined, "No such group");
    ws.run(
      new DropActions(ws.context()).all(
        titles.map((title) => ({ task: ws.task(title), from })),
        from,
        ws.task("B").id,
      ),
    );
    expect(Moved.outline(Moved.home(ws, projectId))[0]).toStrictEqual([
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
    const { ws, projectId } = Moved.seeded();
    const titles = Array.from({ length: 300 }, (_, n) => `T${String(n)}`);
    for (const title of titles) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), {
          ...Workspaces.noDefaults,
          projectId,
        }),
      );
      ws.run(
        new TaskActions(ws.context()).update(ws.task(title), { order: "V" }),
      );
    }
    ws.run(new TaskActions(ws.context()).update(ws.task("A"), { order: "V" }));
    ws.run(new TaskActions(ws.context()).update(ws.task("C"), { order: "V1" }));
    const [from] = Moved.home(ws, projectId).groups;
    const tied = from?.nodes.filter(({ task }) => task.order === "V") ?? [];
    const second = tied[1]?.task.id;
    assert.ok(from !== undefined && second !== undefined, "No tied tasks");
    ws.run(
      new DropActions(ws.context()).all(
        [{ task: ws.task("B"), from }],
        from,
        second,
      ),
    );
    const orders = [...ws.state.task.values()].map((task) => task.order);
    expect(Math.max(...orders.map((order) => order.length))).toBeLessThan(20);
    expect(Moved.outline(Moved.home(ws, projectId))[0]?.[1]).toBe("B");
  });
});
