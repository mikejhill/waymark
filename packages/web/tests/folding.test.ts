/** @file Tests for folding groups and sub-tasks away in a list. */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskLineActions,
  Arranger,
  DEFAULT_DISPLAY,
  Folds,
  SidebarParts,
  FoldActions,
  SidebarActions,
  MoveActions,
  ReadingContexts,
  ViewResolver,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace with headings to fold, and reads its views. */
class Yard {
  static readonly everything: ViewRef = { kind: "builtin", id: "everything" };

  /** Two projects; one has a section with a task, an empty section, and a task with sub-tasks. */
  static yard(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Yard", null));
    for (const name of ["Beds", "Bare"]) {
      ws.run(
        new ProjectActions(ws.context()).addSection(ws.projectId("Yard"), name),
      );
    }
    for (const line of ["Call Ann", "Rake #Yard", "Sow #Yard /Beds"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    for (const [line, parent] of [
      ["Dig", "Sow"],
      ["Rest", "Dig"],
      ["Water", "Sow"],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          {
            parentId: ws.task(parent).id,
          },
        ),
      );
    }
    return ws;
  }

  /** A view as a list shows it. */
  static shown(
    ws: Workspace,
    ref: ViewRef = Yard.everything,
    options: Partial<DisplayOptions> = {},
  ): ResolvedView {
    const view = new Arranger({
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    }).arrange(
      new ViewResolver(ws.state).resolve(ref, ws.now),
      { ...DEFAULT_DISPLAY, ...options },
      [],
    );
    return new Folds(ws.state).hide(view, "a view");
  }

  /** Headings with their count and tasks. */
  static outline(view: ResolvedView): [string | null, number, string[]][] {
    return view.groups.map(({ title, count, nodes }) => [
      title,
      count ?? 0,
      nodes.map(({ task }) => task.title),
    ]);
  }

  /** The group with a title. */
  static titled(view: ResolvedView, title: string): TaskGroup {
    const found = view.groups.find((group) => group.title === title);
    if (found === undefined) {
      throw new Error(`No group ${title}`);
    }
    return found;
  }
}

describe("Everything", () => {
  it("shows the sections of a project under it, empty ones too", () => {
    const view = Yard.shown(Yard.yard());
    expect(Yard.outline(view)).toStrictEqual([
      ["Inbox", 1, ["Call Ann"]],
      ["Yard", 2, ["Rake"]],
      ["Beds", 1, ["Sow", "Dig", "Rest", "Water"]],
      ["Bare", 0, []],
    ]);
    expect(Yard.titled(view, "Beds").within).toBe(
      Yard.titled(view, "Yard").key,
    );
  });

  it("shows a task whose section was put away, under its project", () => {
    const ws = Yard.yard();
    const { sectionId } = ws.task("Sow");
    ws.run([
      {
        id: "x",
        type: "update",
        at: ws.now.toISOString(),
        target: {
          kind: "section",
          id: sectionId ?? "",
          changes: { archivedAt: ws.now.toISOString() },
        },
      },
    ]);
    const nodes = Yard.titled(Yard.shown(ws), "Yard").nodes;
    expect(nodes.map(({ task }) => task.title)).toContain("Sow");
    // Its own page leaves it out, and so does the text made of it, which would move the task.
    const page = Yard.shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(Yard.outline(page)).toStrictEqual([
      [null, 1, ["Rake"]],
      ["Bare", 0, []],
    ]);
  });

  it("is a column for each project on a board, with all its tasks", () => {
    expect(
      Yard.outline(
        Yard.shown(Yard.yard(), Yard.everything, { layout: "board" }),
      ),
    ).toStrictEqual([
      ["Inbox", 1, ["Call Ann"]],
      ["Yard", 2, ["Rake", "Sow", "Dig", "Rest", "Water"]],
    ]);
  });
});

describe("foldGroup", () => {
  it("folds a project with its sections, and keeps its count", () => {
    const ws = Yard.yard();
    ws.run(
      new FoldActions(ws.context()).foldGroup(
        Yard.titled(Yard.shown(ws), "Yard"),
        true,
      ),
    );
    const view = Yard.shown(ws);
    expect(view.groups.map(({ title }) => title)).toStrictEqual([
      "Inbox",
      "Yard",
    ]);
    expect(Yard.titled(view, "Yard")).toMatchObject({
      count: 2,
      fold: { folded: true },
    });
    // It is the same project wherever it is a heading, and nothing on its own page.
    const flat = Yard.shown(ws, Yard.everything, { grouping: "project" });
    expect(Yard.titled(flat, "Yard").fold?.folded).toBe(true);
    const page = Yard.shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(page.groups.some(({ fold }) => fold?.folded === true)).toBe(false);
    ws.run(
      new FoldActions(ws.context()).foldGroup(Yard.titled(view, "Yard"), false),
    );
    expect(Yard.shown(ws).groups).toHaveLength(4);
  });

  it("folds a section on every page that has it", () => {
    const ws = Yard.yard();
    ws.run(
      new FoldActions(ws.context()).foldGroup(
        Yard.titled(Yard.shown(ws), "Beds"),
        true,
      ),
    );
    const page = Yard.shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(Yard.titled(page, "Beds").fold?.folded).toBe(true);
  });

  it("does nothing when it is so already", () => {
    const ws = Yard.yard();
    const group = Yard.titled(Yard.shown(ws), "Beds");
    expect(new FoldActions(ws.context()).foldGroup(group, false)).toStrictEqual(
      [],
    );
    expect(
      new FoldActions(ws.context()).foldGroup(
        { key: "", title: "", sectionId: null, nodes: [] },
        true,
      ),
    ).toStrictEqual([]);
  });

  it("keeps other headings by view and name, beside the parts of the sidebar", () => {
    const ws = Yard.yard();
    ws.run(new SidebarActions(ws.context()).fold("labels", true));
    const by = (): ResolvedView =>
      Yard.shown(ws, Yard.everything, { grouping: "priority" });
    ws.run(
      new FoldActions(ws.context()).foldGroup(
        Yard.titled(by(), "Priority 4"),
        true,
      ),
    );
    expect(Yard.titled(by(), "Priority 4").fold?.folded).toBe(true);
    expect(new SidebarParts(ws.state).folded().has("labels")).toBe(true);
    ws.run(
      new FoldActions(ws.context()).foldGroup(
        Yard.titled(by(), "Priority 4"),
        false,
      ),
    );
    expect(Yard.titled(by(), "Priority 4").fold?.folded).toBe(false);
    expect(new SidebarParts(ws.state).folded().has("labels")).toBe(true);
  });

  it("forgets the oldest names when there are too many", () => {
    const ws = Yard.yard();
    ws.run(new SidebarActions(ws.context()).fold("labels", true));
    const fold = (at: number): void => {
      const name = `day ${String(at)} ${"x".repeat(180)}`;
      const id = encodeURIComponent(`a view|${name}`);
      ws.run(
        new FoldActions(ws.context()).foldGroup(
          {
            key: name,
            title: name,
            sectionId: null,
            nodes: [],
            fold: { place: { kind: "named", id }, folded: false },
          },
          true,
        ),
      );
    };
    for (let at = 0; at < 60; at += 1) {
      fold(at);
    }
    const names = [...new SidebarParts(ws.state).folded()];
    expect(names.join(",").length).toBeLessThanOrEqual(8000);
    expect(names).toContain("labels");
    expect(names.at(-1)).toContain("day%2059");
    expect(names.some((name) => name.includes("day%200%20"))).toBe(false);
  });
});

describe("foldTask", () => {
  it("hides all that is under a task, and marks which tasks have sub-tasks", () => {
    const ws = Yard.yard();
    ws.run(new FoldActions(ws.context()).foldTask(ws.task("Dig").id, true));
    const nodes = Yard.titled(Yard.shown(ws), "Beds").nodes;
    expect(
      nodes.map(({ task, isParent }) => [task.title, isParent]),
    ).toStrictEqual([
      ["Sow", true],
      ["Dig", true],
      ["Water", false],
    ]);
    ws.run(new FoldActions(ws.context()).foldTask(ws.task("Sow").id, true));
    expect(Yard.titled(Yard.shown(ws), "Beds").nodes).toHaveLength(1);
    expect(Yard.titled(Yard.shown(ws), "Beds").count).toBe(1);
    expect(
      new FoldActions(ws.context()).foldTask(ws.task("Sow").id, true),
    ).toStrictEqual([]);
  });

  it("hides what is under a folded task in a sorted list too", () => {
    const ws = Yard.yard();
    ws.run(new FoldActions(ws.context()).foldTask(ws.task("Sow").id, true));
    const view = Yard.shown(ws, Yard.everything, {
      grouping: "none",
      sorting: "name",
    });
    expect(view.groups[0]?.nodes.map(({ task }) => task.title)).toStrictEqual([
      "Call Ann",
      "Rake",
      "Sow",
    ]);
  });

  it("shows a task that is moved under a folded one", () => {
    const ws = Yard.yard();
    ws.run(new FoldActions(ws.context()).foldTask(ws.task("Sow").id, true));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Weed #Yard /Beds"),
        Workspaces.noDefaults,
      ),
    );
    ws.run(new MoveActions(ws.context()).indent(ws.task("Weed")));
    expect(ws.task("Sow").collapsed).toBe(false);
  });
});
