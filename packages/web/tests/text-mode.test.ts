/** @file Tests for text mode: a list written as plain text, and text applied back to the list. */

import { describe, expect, it } from "vitest";

import {
  addProject,
  addSection,
  addTask,
  applyListText,
  lineText,
  listEntries,
  matchLines,
  parseListText,
  resolveView,
  updateTask,
  type ListTarget,
} from "../src/workspace/index.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** A Home project with a section and a parent task holding a sub-task. */
function seeded(): { ws: Workspace; target: ListTarget } {
  const ws = new Workspace();
  ws.run(addProject(ws.context(), "Home", null));
  const projectId = ws.projectId("Home");
  ws.run(addSection(ws.context(), projectId, "Garden"));
  const defaults = { ...NO_DEFAULTS, projectId };
  ws.run(addTask(ws.context(), ws.draft("Fix gate p2"), defaults));
  ws.run(addTask(ws.context(), ws.draft("Buy hinges"), defaults));
  ws.run(
    addTask(ws.context(), ws.draft("Measure post"), defaults, {
      parentId: ws.task("Fix gate").id,
    }),
  );
  const garden = [...ws.state.section.values()][0]?.id ?? null;
  ws.run(
    addTask(ws.context(), ws.draft("Water roses"), defaults, {
      sectionId: garden,
    }),
  );
  return {
    ws,
    target: { projectId, sectionId: null, dueToday: false, labels: [] },
  };
}

/** The project's rows as text mode shows them. */
function shown(ws: Workspace, projectId: string): string[] {
  const view = resolveView(
    ws.state,
    { kind: "project", id: projectId },
    ws.now,
  );
  return listEntries(view, ws.context()).map((entry) => entry.line);
}

/** Apply text to the Home project and return the counts. */
function save(
  ws: Workspace,
  target: ListTarget,
  text: string,
): { added: number; changed: number; removed: number } {
  const view = resolveView(
    ws.state,
    { kind: "project", id: target.projectId },
    ws.now,
  );
  const change = applyListText(
    ws.context(),
    target,
    listEntries(view, ws.context()),
    text,
  );
  ws.run(change.commands);
  return {
    added: change.added,
    changed: change.changed,
    removed: change.removed,
  };
}

describe("parseListText", () => {
  it("reads indentation, bullets, and section lines, skipping blanks", () => {
    const lines = parseListText(
      "Errands:\n- Buy milk\n\n\t[ ] Oat milk\n      Too deep\nSecond",
    );
    expect(lines.map(lineText)).toEqual([
      "Errands:",
      "Buy milk",
      "  Oat milk",
      "    Too deep",
      "Second",
    ]);
    expect(parseListText("    Starts deep")).toEqual([
      { kind: "task", depth: 0, text: "Starts deep" },
    ]);
  });
});

describe("matchLines", () => {
  it("keeps equal rows, pairs changed rows as edits, and lists the rest", () => {
    const { matches, removed } = matchLines(
      ["a", "b", "c", "S:"],
      ["a", "b2", "d", "S:"],
    );
    expect(matches).toEqual([
      { kind: "kept", from: 0 },
      { kind: "edited", from: 1 },
      { kind: "edited", from: 2 },
      { kind: "kept", from: 3 },
    ]);
    expect(removed).toEqual([]);
    expect(matchLines(["a", "S:"], ["T:", "b"]).removed).toEqual([]);
    expect(matchLines(["a", "b"], ["a"]).removed).toEqual([1]);
  });

  it("finds a row that moved past others, rather than taking it for another", () => {
    const before = ["a", "b", "c", "d", "e"];
    const after = ["b", "c", "x", "e", "a"];
    const { matches, removed } = matchLines(before, after);
    expect(matches[4]).toEqual({ kind: "edited", from: 0 });
    expect(matches[2]).toEqual({ kind: "edited", from: 3 });
    expect(removed).toEqual([]);
  });

  it("compares a long list with one change at once", () => {
    const before = Array.from({ length: 20_000 }, (_, i) => `row ${String(i)}`);
    const after = before.with(10_000, "changed");
    const { matches, removed } = matchLines(before, after);
    expect(matches[10_000]).toEqual({ kind: "edited", from: 10_000 });
    expect(matches[19_999]).toEqual({ kind: "kept", from: 19_999 });
    expect(removed).toEqual([]);
  });
});

describe("text mode", () => {
  it("shows a project as task lines with sub-tasks indented and sections as headings", () => {
    const { ws, target } = seeded();
    expect(shown(ws, target.projectId)).toEqual([
      "Fix gate p2",
      "  Measure post",
      "Buy hinges",
      "Garden:",
      "Water roses",
    ]);
  });

  it("changes nothing when the text is saved as shown", () => {
    const { ws, target } = seeded();
    const text = shown(ws, target.projectId).join("\n");
    const view = resolveView(
      ws.state,
      { kind: "project", id: target.projectId },
      ws.now,
    );
    const change = applyListText(
      ws.context(),
      target,
      listEntries(view, ws.context()),
      text,
    );
    expect(change.commands).toEqual([]);
  });

  it("edits, adds, nests, moves between sections, and removes in one pass", () => {
    const { ws, target } = seeded();
    const counts = save(
      ws,
      target,
      [
        "Fix gate p1 @tools",
        "  Measure post",
        "  Buy screws",
        "Garden:",
        "Water roses",
        "Buy hinges",
        "Shed:",
        "Paint shed",
      ].join("\n"),
    );
    expect(counts).toEqual({ added: 3, changed: 2, removed: 0 });
    expect(shown(ws, target.projectId)).toEqual([
      "Fix gate p1 @tools",
      "  Measure post",
      "  Buy screws",
      "Garden:",
      "Water roses",
      "Buy hinges",
      "Shed:",
      "Paint shed",
    ]);
    expect(ws.task("Fix gate").priority).toBe(1);
  });

  it("leaves alone what someone else changed while the text was open", () => {
    const { ws, target } = seeded();
    const entries = listEntries(
      resolveView(ws.state, { kind: "project", id: target.projectId }, ws.now),
      ws.context(),
    );
    const change = { title: "Mend gate", priority: 3 } as const;
    ws.run(updateTask(ws.context(), ws.task("Fix gate"), change));
    ws.run(updateTask(ws.context(), ws.task("Buy hinges"), { priority: 1 }));
    const text = [
      "Buy steel hinges",
      "Garden:",
      "Water roses",
      "Fix gate p2",
      "  Measure post",
    ].join("\n");
    ws.run(applyListText(ws.context(), target, entries, text).commands);
    expect(shown(ws, target.projectId)).toEqual([
      "Buy steel hinges p1",
      "Garden:",
      "Water roses",
      "Mend gate p3",
      "  Measure post",
    ]);
  });

  it("leaves a task where someone else put it while the text was open", () => {
    const { ws, target } = seeded();
    const entries = listEntries(
      resolveView(ws.state, { kind: "project", id: target.projectId }, ws.now),
      ws.context(),
    );
    const parentId = ws.task("Fix gate").id;
    ws.run(updateTask(ws.context(), ws.task("Buy hinges"), { parentId }));
    const text = entries
      .map(({ line }) => line.replace("Water", "Feed"))
      .join("\n");
    ws.run(applyListText(ws.context(), target, entries, text).commands);
    expect(ws.task("Feed roses").deletedAt).toBeNull();
    expect(ws.task("Buy hinges").parentId).toBe(parentId);
  });

  it("removes deleted rows to the trash and lifts a sub-task out by unindenting", () => {
    const { ws, target } = seeded();
    const counts = save(
      ws,
      target,
      ["Measure post", "Buy hinges", "Garden:", "Water roses"].join("\n"),
    );
    expect(counts.removed).toBe(1);
    expect(ws.task("Fix gate").deletedAt).not.toBeNull();
    expect(ws.task("Measure post").deletedAt).toBeNull();
    expect(ws.task("Measure post").parentId).toBeNull();
  });

  it("reorders rows", () => {
    const { ws, target } = seeded();
    save(
      ws,
      target,
      [
        "Buy hinges",
        "Fix gate p2",
        "  Measure post",
        "Garden:",
        "Water roses",
      ].join("\n"),
    );
    expect(shown(ws, target.projectId).slice(0, 3)).toEqual([
      "Buy hinges",
      "Fix gate p2",
      "  Measure post",
    ]);
  });

  it("renames a section by editing its heading", () => {
    const { ws, target } = seeded();
    save(
      ws,
      target,
      [
        "Fix gate p2",
        "  Measure post",
        "Buy hinges",
        "Yard:",
        "Water roses",
      ].join("\n"),
    );
    expect([...ws.state.section.values()].map((s) => s.name)).toEqual(["Yard"]);
  });

  it("sends a row to another project it names, with its sub-tasks", () => {
    const { ws, target } = seeded();
    ws.run(addProject(ws.context(), "Work", null));
    save(
      ws,
      target,
      [
        "Fix gate p2 #Work",
        "  Measure post",
        "Buy hinges",
        "Garden:",
        "Water roses",
      ].join("\n"),
    );
    const work = ws.projectId("Work");
    expect(ws.task("Fix gate").projectId).toBe(work);
    expect(ws.task("Measure post").projectId).toBe(work);
  });

  it("adds pasted rows with the view's defaults", () => {
    const ws = new Workspace();
    const inbox = [...ws.state.project.values()][0]?.id ?? "";
    const change = applyListText(
      ws.context(),
      { projectId: inbox, sectionId: null, dueToday: true, labels: ["home"] },
      [],
      "Pack bags\n  Socks\nCall taxi tomorrow",
    );
    ws.run(change.commands);
    expect(change.added).toBe(3);
    expect(ws.task("Pack bags").due?.text).toBe("today");
    expect(ws.task("Pack bags").labels).toEqual(["home"]);
    expect(ws.task("Socks").due).toBeNull();
    expect(ws.task("Socks").parentId).toBe(ws.task("Pack bags").id);
    expect(ws.task("Call taxi").due?.text).toBe("tomorrow");
  });

  it("puts pasted rows after the tasks already in the list", () => {
    const { ws, target } = seeded();
    ws.run(
      applyListText(ws.context(), target, [], "Oil hinges\nSweep porch")
        .commands,
    );
    expect(shown(ws, target.projectId).slice(0, 5)).toEqual([
      "Fix gate p2",
      "  Measure post",
      "Buy hinges",
      "Oil hinges",
      "Sweep porch",
    ]);
  });
});
