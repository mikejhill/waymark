/** @file Tests for folding groups and sub-tasks away in a list. */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskLineActions,
  arrange,
  DEFAULT_DISPLAY,
  foldAway,
  foldedParts,
  foldGroup,
  foldPart,
  foldTask,
  indent,
  ReadingContexts,
  resolveView,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

const EVERYTHING: ViewRef = { kind: "builtin", id: "everything" };

/** Two projects; one has a section with a task, an empty section, and a task with sub-tasks. */
function yard(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Yard", null));
  for (const name of ["Beds", "Bare"]) {
    ws.run(
      new ProjectActions(ws.context()).addSection(ws.projectId("Yard"), name),
    );
  }
  for (const line of ["Call Ann", "Rake #Yard", "Sow #Yard /Beds"]) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  for (const [line, parent] of [
    ["Dig", "Sow"],
    ["Rest", "Dig"],
    ["Water", "Sow"],
  ] as const) {
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS, {
        parentId: ws.task(parent).id,
      }),
    );
  }
  return ws;
}

/** A view as a list shows it. */
function shown(
  ws: Workspace,
  ref: ViewRef = EVERYTHING,
  options: Partial<DisplayOptions> = {},
): ResolvedView {
  const view = arrange(
    resolveView(ws.state, ref, ws.now),
    { ...DEFAULT_DISPLAY, ...options },
    [],
    { state: ws.state, today: new ReadingContexts(ws.state).localDate(ws.now) },
  );
  return foldAway(view, ws.state, "a view");
}

/** Headings with their count and tasks. */
function outline(view: ResolvedView): [string | null, number, string[]][] {
  return view.groups.map(({ title, count, nodes }) => [
    title,
    count ?? 0,
    nodes.map(({ task }) => task.title),
  ]);
}

/** The group with a title. */
function titled(view: ResolvedView, title: string): TaskGroup {
  const found = view.groups.find((group) => group.title === title);
  if (found === undefined) {
    throw new Error(`No group ${title}`);
  }
  return found;
}

describe("Everything", () => {
  it("shows the sections that have tasks under their project", () => {
    const view = shown(yard());
    expect(outline(view)).toStrictEqual([
      ["Inbox", 1, ["Call Ann"]],
      ["Yard", 2, ["Rake"]],
      ["Beds", 1, ["Sow", "Dig", "Rest", "Water"]],
    ]);
    expect(titled(view, "Beds").within).toBe(titled(view, "Yard").key);
  });

  it("shows a task whose section was put away, under its project", () => {
    const ws = yard();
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
    const nodes = titled(shown(ws), "Yard").nodes;
    expect(nodes.map(({ task }) => task.title)).toContain("Sow");
    // Its own page leaves it out, and so does the text made of it, which would move the task.
    const page = shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(outline(page)).toStrictEqual([
      [null, 1, ["Rake"]],
      ["Bare", 0, []],
    ]);
  });

  it("is a column for each project on a board, with all its tasks", () => {
    expect(
      outline(shown(yard(), EVERYTHING, { layout: "board" })),
    ).toStrictEqual([
      ["Inbox", 1, ["Call Ann"]],
      ["Yard", 2, ["Rake", "Sow", "Dig", "Rest", "Water"]],
    ]);
  });
});

describe("foldGroup", () => {
  it("folds a project with its sections, and keeps its count", () => {
    const ws = yard();
    ws.run(foldGroup(ws.context(), titled(shown(ws), "Yard"), true));
    const view = shown(ws);
    expect(view.groups.map(({ title }) => title)).toStrictEqual([
      "Inbox",
      "Yard",
    ]);
    expect(titled(view, "Yard")).toMatchObject({
      count: 2,
      fold: { folded: true },
    });
    // It is the same project wherever it is a heading, and nothing on its own page.
    const flat = shown(ws, EVERYTHING, { grouping: "project" });
    expect(titled(flat, "Yard").fold?.folded).toBe(true);
    const page = shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(page.groups.some(({ fold }) => fold?.folded)).toBe(false);
    ws.run(foldGroup(ws.context(), titled(view, "Yard"), false));
    expect(shown(ws).groups).toHaveLength(3);
  });

  it("folds a section on every page that has it", () => {
    const ws = yard();
    ws.run(foldGroup(ws.context(), titled(shown(ws), "Beds"), true));
    const page = shown(ws, { kind: "project", id: ws.projectId("Yard") });
    expect(titled(page, "Beds").fold?.folded).toBe(true);
  });

  it("does nothing when it is so already", () => {
    const ws = yard();
    const group = titled(shown(ws), "Beds");
    expect(foldGroup(ws.context(), group, false)).toStrictEqual([]);
    expect(
      foldGroup(
        ws.context(),
        { key: "", title: "", sectionId: null, nodes: [] },
        true,
      ),
    ).toStrictEqual([]);
  });

  it("keeps other headings by view and name, beside the parts of the sidebar", () => {
    const ws = yard();
    ws.run(foldPart(ws.context(), "labels", true));
    const by = (): ResolvedView =>
      shown(ws, EVERYTHING, { grouping: "priority" });
    ws.run(foldGroup(ws.context(), titled(by(), "Priority 4"), true));
    expect(titled(by(), "Priority 4").fold?.folded).toBe(true);
    expect(foldedParts(ws.state).has("labels")).toBe(true);
    ws.run(foldGroup(ws.context(), titled(by(), "Priority 4"), false));
    expect(titled(by(), "Priority 4").fold?.folded).toBe(false);
    expect(foldedParts(ws.state).has("labels")).toBe(true);
  });

  it("forgets the oldest names when there are too many", () => {
    const ws = yard();
    ws.run(foldPart(ws.context(), "labels", true));
    const fold = (at: number): void => {
      const name = `day ${String(at)} ${"x".repeat(180)}`;
      const id = encodeURIComponent(`a view|${name}`);
      ws.run(
        foldGroup(
          ws.context(),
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
    const names = [...foldedParts(ws.state)];
    expect(names.join(",").length).toBeLessThanOrEqual(8000);
    expect(names).toContain("labels");
    expect(names.at(-1)).toContain("day%2059");
    expect(names.some((name) => name.includes("day%200%20"))).toBe(false);
  });
});

describe("foldTask", () => {
  it("hides all that is under a task, and marks which tasks have sub-tasks", () => {
    const ws = yard();
    ws.run(foldTask(ws.context(), ws.task("Dig").id, true));
    const nodes = titled(shown(ws), "Beds").nodes;
    expect(
      nodes.map(({ task, isParent }) => [task.title, isParent]),
    ).toStrictEqual([
      ["Sow", true],
      ["Dig", true],
      ["Water", false],
    ]);
    ws.run(foldTask(ws.context(), ws.task("Sow").id, true));
    expect(titled(shown(ws), "Beds").nodes).toHaveLength(1);
    expect(titled(shown(ws), "Beds").count).toBe(1);
    expect(foldTask(ws.context(), ws.task("Sow").id, true)).toStrictEqual([]);
  });

  it("hides nothing in a sorted list, which has no tree", () => {
    const ws = yard();
    ws.run(foldTask(ws.context(), ws.task("Sow").id, true));
    const view = shown(ws, EVERYTHING, { grouping: "none", sorting: "name" });
    expect(view.groups[0]?.nodes).toHaveLength(6);
  });

  it("shows a task that is moved under a folded one", () => {
    const ws = yard();
    ws.run(foldTask(ws.context(), ws.task("Sow").id, true));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Weed #Yard /Beds"),
        NO_DEFAULTS,
      ),
    );
    ws.run(indent(ws.context(), ws.task("Weed")));
    expect(ws.task("Sow").collapsed).toBe(false);
  });
});
