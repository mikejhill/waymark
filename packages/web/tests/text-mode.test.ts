/** @file Tests for text mode: a list written as plain text, and text applied back to the list. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import {
  CommentActions,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  ListChanges,
  CommentLists,
  ListEntries,
  ListMarkup,
  EntityActions,
  type ListChange,
  type ListEntry,
  type ListTarget,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a project, and edits it as text. */
class TextMode {
  /** A Home project with a section and a parent task holding a sub-task. */
  static seeded(): { ws: Workspace; target: ListTarget } {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    const projectId = ws.projectId("Home");
    ws.run(new ProjectActions(ws.context()).addSection(projectId, "Garden"));
    const defaults = { ...Workspaces.noDefaults, projectId };
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Fix gate p2"), defaults),
    );
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Buy hinges"), defaults),
    );
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Measure post"),
        defaults,
        {
          parentId: ws.task("Fix gate").id,
        },
      ),
    );
    const garden = [...ws.state.section.values()][0]?.id ?? null;
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Water roses"), defaults, {
        sectionId: garden,
      }),
    );
    return {
      ws,
      target: { projectId, sectionId: null, dueToday: false, labels: [] },
    };
  }

  /** What is in a project, as its text is opened with. */
  static opened(ws: Workspace, projectId: string): ListEntry[] {
    return ListEntries.of({ kind: "project", id: projectId }, ws.context());
  }

  /** The lines of a project's text, without their numbers. */
  static shown(ws: Workspace, projectId: string): string[] {
    return TextMode.textOf(ws, projectId)
      .split("\n")
      .map((line) => line.replace(/\[\d+\] /, ""));
  }

  /** A project's text. */
  static textOf(ws: Workspace, projectId: string): string {
    return ListMarkup.write(TextMode.opened(ws, projectId));
  }

  /** What a text changes, each change on a line. */
  static editsOf({ edits }: ListChange): string[] {
    return edits.map(({ kind, name, detail }) =>
      [kind, name, detail].filter((part) => part !== "").join(" | "),
    );
  }

  /** Save the text of a project and return what it changed. */
  static save(ws: Workspace, target: ListTarget, lines: string[]): string[] {
    const change = new ListChanges(ws.context()).apply(
      target,
      TextMode.opened(ws, target.projectId),
      lines.join("\n"),
    );
    assert.deepEqual(change.problems, []);
    ws.run(change.commands);
    return TextMode.editsOf(change);
  }
}

describe("readList", () => {
  it("tells by how a line begins what it is, and never by how it ends", () => {
    const { lines, problems } = ListMarkup.read(
      "Pack:\n- Buy milk\n\n\t[ ] Oat milk\n      Too deep\n## Errands\nSecond\n> Notes\n>\n  > More",
    );
    expect(problems).toStrictEqual([]);
    expect(
      ListMarkup.write(
        lines.map((line) =>
          line.kind === "task"
            ? {
                kind: "task",
                depth: line.depth,
                text: line.text,
                description: line.description,
              }
            : { kind: "section", name: line.name },
        ),
      ),
    ).toBe(
      "Pack:\nBuy milk\n  Oat milk\n    Too deep\n## Errands\nSecond\n  > Notes\n  >\n  > More",
    );
    expect(lines.map(({ at }) => at)).toStrictEqual([1, 2, 4, 5, 6, 7]);
  });

  it("reads the number in front of a line, and nothing else from it", () => {
    const { lines } = ListMarkup.read(
      "[7] [ ] is no box here\n## [2] Home\n[x] New",
    );
    expect(lines).toMatchObject([
      { number: 7, text: "[ ] is no box here" },
      { number: 2, name: "Home" },
      { number: null, text: "New" },
    ]);
  });

  it("says which line cannot be read, and why", () => {
    const { problems } = ListMarkup.read("> Nobody's\n## \nTask");
    expect(problems.map(({ at }) => at)).toStrictEqual([1, 2]);
  });

  it("writes text that reads back the same, whatever a line begins with", () => {
    const rows = [
      "# of guests",
      "> 5 kg",
      "[1] first",
      "- 3 degrees",
      "[x] marks it",
    ].map((text) => ({
      kind: "task" as const,
      depth: 0,
      text,
      description: "",
    }));
    const again = ListMarkup.read(ListMarkup.write(rows)).lines;
    expect(
      again.map((line) => ("text" in line ? line.text : "")),
    ).toStrictEqual(rows.map(({ text }) => `\\${text}`));
    const section = [{ kind: "section" as const, name: "[1] First" }];
    expect(ListMarkup.read(ListMarkup.write(section)).lines[0]).toMatchObject({
      name: "[1] First",
      number: null,
    });
  });
});

describe("text mode", () => {
  it("numbers what is there, and shows sections, sub-tasks, and descriptions", () => {
    const { ws, target } = TextMode.seeded();
    const description = "By the road.\n\n- left post";
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Fix gate"), {
        description,
      }),
    );
    expect(TextMode.textOf(ws, target.projectId).split("\n")).toStrictEqual([
      "[1] Fix gate p2",
      "  > By the road.",
      "  >",
      "  > - left post",
      "  [2] Measure post",
      "[3] Buy hinges",
      "## [4] Garden",
      "[5] Water roses",
    ]);
  });

  it("changes nothing when the text is saved as shown", () => {
    const { ws, target } = TextMode.seeded();
    const text = TextMode.textOf(ws, target.projectId);
    const entries = TextMode.opened(ws, target.projectId);
    const change = new ListChanges(ws.context()).apply(target, entries, text);
    expect(change).toStrictEqual({ commands: [], edits: [], problems: [] });
  });

  it("keeps what a line stands for, however its words change and wherever it goes", () => {
    const { ws, target } = TextMode.seeded();
    const gate = ws.task("Fix gate").id;
    const hinges = ws.task("Buy hinges").id;
    expect(
      TextMode.save(ws, target, [
        "[3] Fix gate",
        "## [4] Yard",
        "[5] Water roses",
        "[1] Buy hinges p2",
        "  [2] Measure post",
      ]),
    ).toStrictEqual([
      "changed | Garden | section, now Yard",
      "changed | Buy hinges | title",
      "changed | Fix gate | title",
      "moved | Buy hinges | to Yard",
    ]);
    expect(ws.task("Fix gate").id).toBe(hinges);
    expect(ws.task("Buy hinges").id).toBe(gate);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual([
      "Fix gate",
      "## Yard",
      "Water roses",
      "Buy hinges p2",
      "  Measure post",
    ]);
  });

  it("edits, adds, nests, moves between sections, and removes in one pass", () => {
    const { ws, target } = TextMode.seeded();
    expect(
      TextMode.save(ws, target, [
        "[1] Fix gate p1 @tools",
        "  Buy screws",
        "## [4] Garden",
        "[5] Water roses",
        "[3] Buy hinges",
        "## Shed",
        "Paint shed: twice",
        "> Green",
      ]),
    ).toStrictEqual([
      "added | Shed | section",
      "changed | Fix gate | priority, labels",
      "added | Buy screws | sub-task",
      "moved | Buy hinges | to Garden",
      "added | Paint shed: twice",
      "deleted | Measure post",
    ]);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual([
      "Fix gate p1 @tools",
      "  Buy screws",
      "## Garden",
      "Water roses",
      "Buy hinges",
      "## Shed",
      "Paint shed: twice",
      "  > Green",
    ]);
  });

  it("puts sections in the order written, with their tasks", () => {
    const { ws, target } = TextMode.seeded();
    ws.run(
      new ProjectActions(ws.context()).addSection(target.projectId, "Shed"),
    );
    ws.run(
      new ProjectActions(ws.context()).addSection(target.projectId, "Porch"),
    );
    const changes = TextMode.save(ws, target, [
      "[3] Buy hinges",
      "[1] Fix gate p2",
      "  [2] Measure post",
      "## [7] Porch",
      "## [4] Garden",
      "[5] Water roses",
      "## Attic",
      "## [6] Shed",
    ]);
    expect(changes).toStrictEqual([
      "moved | Porch | section",
      "added | Attic | section",
      "moved | Buy hinges",
    ]);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual([
      "Buy hinges",
      "Fix gate p2",
      "  Measure post",
      "## Porch",
      "## Garden",
      "Water roses",
      "## Attic",
      "## Shed",
    ]);
  });

  it("writes a description, and clears one whose lines are gone", () => {
    const { ws, target } = TextMode.seeded();
    const roses = ws.task("Water roses");
    ws.run(
      new TaskActions(ws.context()).update(roses, {
        description: "Twice a week",
      }),
    );
    const lines = TextMode.textOf(ws, target.projectId).split("\n");
    expect(
      TextMode.save(ws, target, [
        lines[0] ?? "",
        "  > By the road",
        ...lines.slice(1, -1),
      ]),
    ).toStrictEqual([
      "changed | Fix gate | description",
      "changed | Water roses | description",
    ]);
    expect(ws.task("Fix gate").description).toBe("By the road");
    expect(ws.task("Water roses").description).toBe("");
  });

  it("keeps comments with their task, and says when they go with it", () => {
    const { ws, target } = TextMode.seeded();
    const owner = { kind: "task", id: ws.task("Buy hinges").id } as const;
    ws.run(new CommentActions(ws.context()).add(owner, "Brass ones", []));
    TextMode.save(ws, target, [
      "[1] Fix gate p2",
      "  [2] Measure post",
      "## [4] Garden",
      "[5] Water roses",
      "[3] Buy brass hinges",
    ]);
    const moved = { kind: "task", id: ws.task("Buy brass hinges").id } as const;
    expect(new CommentLists(ws.state).on(moved)).toHaveLength(1);
    expect(
      TextMode.save(ws, target, [
        "[1] Fix gate p2",
        "  [2] Measure post",
        "## [3] Garden",
      ]),
    ).toStrictEqual([
      "deleted | Water roses",
      "deleted | Buy brass hinges | with 1 comment",
    ]);
  });

  it("deletes a section whose line is gone, and keeps the tasks that are still written", () => {
    const { ws, target } = TextMode.seeded();
    expect(
      TextMode.save(ws, target, [
        "[1] Fix gate p2",
        "  [2] Measure post",
        "[3] Buy hinges",
        "[5] Water roses",
      ]),
    ).toStrictEqual([
      "moved | Water roses | above the sections",
      "deleted | Garden | section",
    ]);
    expect(TextMode.shown(ws, target.projectId).at(-1)).toBe("Water roses");
    expect(ws.task("Water roses").deletedAt).toBeNull();
  });

  it("takes the second line with a number for a new task", () => {
    const { ws, target } = TextMode.seeded();
    const lines = TextMode.textOf(ws, target.projectId).split("\n");
    expect(
      TextMode.save(ws, target, [...lines, "[5] Water roses again"]),
    ).toStrictEqual(["added | Water roses again"]);
  });

  it("saves nothing while a number or a line makes no sense", () => {
    const { ws, target } = TextMode.seeded();
    const change = new ListChanges(ws.context()).apply(
      target,
      TextMode.opened(ws, target.projectId),
      "> Nobody's\n[9] Fix gate\n## [1] Garden\n[4] Buy hinges\n[5] p1\nNew",
    );
    expect(change.commands).toStrictEqual([]);
    expect(change.problems.map(({ at }) => at)).toStrictEqual([1, 2, 3, 4, 5]);
    const deep = new ListChanges(ws.context()).apply(
      target,
      [],
      "a\n b\n  c\n    d\n      e\n        f\n          g",
    );
    expect(deep.problems.map(({ at }) => at)).toStrictEqual([7]);
  });

  it("leaves alone what someone else changed while the text was open", () => {
    const { ws, target } = TextMode.seeded();
    const entries = TextMode.opened(ws, target.projectId);
    const change = { title: "Mend gate", priority: 3 } as const;
    ws.run(new TaskActions(ws.context()).update(ws.task("Fix gate"), change));
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Buy hinges"), {
        priority: 1,
      }),
    );
    const text = [
      "[3] Buy steel hinges",
      "## [4] Garden",
      "[5] Water roses",
      "[1] Fix gate p2",
      "  [2] Measure post",
    ].join("\n");
    ws.run(new ListChanges(ws.context()).apply(target, entries, text).commands);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual([
      "Buy steel hinges p1",
      "## Garden",
      "Water roses",
      "Mend gate p3",
      "  Measure post",
    ]);
  });

  it("leaves a task where someone else put it, or in the trash, while the text was open", () => {
    const { ws, target } = TextMode.seeded();
    const entries = TextMode.opened(ws, target.projectId);
    const parentId = ws.task("Fix gate").id;
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Buy hinges"), { parentId }),
    );
    ws.run(
      new EntityActions(ws.context()).trash("task", ws.task("Measure post").id),
    );
    const text = ListMarkup.write(entries).replace("Water", "Feed");
    ws.run(new ListChanges(ws.context()).apply(target, entries, text).commands);
    expect(ws.task("Feed roses").deletedAt).toBeNull();
    expect(ws.task("Buy hinges").parentId).toBe(parentId);
    expect(ws.task("Measure post").deletedAt).not.toBeNull();
  });

  it("removes a task to the trash and lifts its sub-task out by unindenting", () => {
    const { ws, target } = TextMode.seeded();
    TextMode.save(ws, target, [
      "[2] Measure post",
      "[3] Buy hinges",
      "## [4] Garden",
      "[5] Water roses",
    ]);
    expect(ws.task("Fix gate").deletedAt).not.toBeNull();
    expect(ws.task("Measure post").deletedAt).toBeNull();
    expect(ws.task("Measure post").parentId).toBeNull();
  });

  it("deletes a task with its sub-tasks as one, so that they come back as one", () => {
    const { ws, target } = TextMode.seeded();
    const text = "[3] Buy hinges\n## [4] Garden\n[5] Water roses";
    const { commands, edits } = new ListChanges(ws.context()).apply(
      target,
      TextMode.opened(ws, target.projectId),
      text,
    );
    expect(commands).toHaveLength(1);
    expect(edits).toHaveLength(2);
    ws.run(commands);
    expect(ws.task("Measure post").deletedAt).not.toBeNull();
  });

  it("keeps a task that has a line, though someone put it in one that has none", () => {
    const { ws, target } = TextMode.seeded();
    const entries = TextMode.opened(ws, target.projectId);
    const parentId = ws.task("Fix gate").id;
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Buy hinges"), { parentId }),
    );
    const text = "[3] Buy hinges\n## [4] Garden\n[5] Water roses";
    ws.run(new ListChanges(ws.context()).apply(target, entries, text).commands);
    expect(ws.task("Fix gate").deletedAt).not.toBeNull();
    expect(ws.task("Buy hinges").deletedAt).toBeNull();
    expect(ws.task("Buy hinges").parentId).toBeNull();
  });

  it("deletes a sub-task whose task leaves the section that is deleted", () => {
    const { ws, target } = TextMode.seeded();
    const defaults = { ...Workspaces.noDefaults, projectId: target.projectId };
    const parentId = ws.task("Water roses").id;
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Fill can"), defaults, {
        parentId,
      }),
    );
    TextMode.save(ws, target, [
      "[1] Fix gate p2",
      "  [2] Measure post",
      "[3] Buy hinges",
      "[5] Water roses",
    ]);
    expect(ws.task("Water roses").deletedAt).toBeNull();
    expect(ws.task("Water roses").sectionId).toBeNull();
    expect(ws.task("Fill can").deletedAt).not.toBeNull();
  });

  it("shows sub-tasks that are folded away, and counts what else goes with a task", () => {
    const { ws, target } = TextMode.seeded();
    const gate = ws.task("Fix gate");
    ws.run(new TaskActions(ws.context()).update(gate, { collapsed: true }));
    const entries = TextMode.opened(ws, target.projectId);
    expect(ListMarkup.write(entries)).toContain("  [2] Measure post");
    const defaults = { ...Workspaces.noDefaults, projectId: target.projectId };
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Ask Sam"), defaults, {
        parentId: gate.id,
      }),
    );
    const text = "[3] Buy hinges\n## [4] Garden\n[5] Water roses";
    expect(
      TextMode.editsOf(
        new ListChanges(ws.context()).apply(target, entries, text),
      ),
    ).toStrictEqual([
      "deleted | Fix gate | with 1 task added since",
      "deleted | Measure post",
    ]);
  });

  it("does not put a task in a section that the text deletes", () => {
    const { ws, target } = TextMode.seeded();
    const { commands, problems } = new ListChanges(ws.context()).apply(
      target,
      TextMode.opened(ws, target.projectId),
      "[1] Fix gate p2\n  [2] Measure post\n[3] Buy hinges /Garden",
    );
    expect(commands).toStrictEqual([]);
    expect(problems.map(({ at }) => at)).toStrictEqual([3]);
  });

  it("puts a task between two that have the same key", () => {
    const { ws, target } = TextMode.seeded();
    const { order } = ws.task("Fix gate");
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Buy hinges"), { order }),
    );
    const lines = TextMode.textOf(ws, target.projectId).split("\n");
    const at = lines.findIndex(
      (line, index) => index > 0 && line.startsWith("["),
    );
    const wanted = lines.toSpliced(at, 0, "Oil it");
    TextMode.save(ws, target, wanted);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual(
      wanted.map((line) => line.replace(/\[\d+\] /, "")),
    );
  });

  it("sends a row to another project it names, with its sub-tasks", () => {
    const { ws, target } = TextMode.seeded();
    ws.run(new ProjectActions(ws.context()).add("Work", null));
    expect(
      TextMode.save(ws, target, [
        "[1] Fix gate p2 #Work",
        "  [2] Measure post",
        "[3] Buy hinges /Garden",
        "## [4] Garden",
        "[5] Water roses",
      ]),
    ).toStrictEqual([
      "moved | Fix gate | to Work",
      "moved | Buy hinges | to Garden",
    ]);
    const work = ws.projectId("Work");
    expect(ws.task("Fix gate").projectId).toBe(work);
    expect(ws.task("Measure post").projectId).toBe(work);
  });

  it("adds pasted rows with the view's defaults", () => {
    const ws = new Workspace();
    const inbox = [...ws.state.project.values()][0]?.id ?? "";
    const change = new ListChanges(ws.context()).apply(
      { projectId: inbox, sectionId: null, dueToday: true, labels: ["home"] },
      [],
      "Pack bags\n  Socks\n[12] Call taxi tomorrow",
    );
    ws.run(change.commands);
    expect(change.edits).toHaveLength(3);
    expect(ws.task("Pack bags").due?.text).toBe("today");
    expect(ws.task("Pack bags").labels).toStrictEqual(["home"]);
    expect(ws.task("Socks").due).toBeNull();
    expect(ws.task("Socks").parentId).toBe(ws.task("Pack bags").id);
    expect(ws.task("Call taxi").due?.text).toBe("tomorrow");
  });

  it("puts pasted rows after the tasks already in the list, or in the section they name", () => {
    const { ws, target } = TextMode.seeded();
    const text = "Oil hinges\nSweep porch\n## garden\nRake leaves";
    ws.run(new ListChanges(ws.context()).apply(target, [], text).commands);
    expect(TextMode.shown(ws, target.projectId)).toStrictEqual([
      "Fix gate p2",
      "  Measure post",
      "Buy hinges",
      "Oil hinges",
      "Sweep porch",
      "## Garden",
      "Water roses",
      "Rake leaves",
    ]);
  });

  it("reads a list of thousands of lines at once", () => {
    const { ws, target } = TextMode.seeded();
    const many = Array.from({ length: 2000 }, (_, i) => `Task ${String(i)}`);
    ws.run(
      new ListChanges(ws.context()).apply(target, [], many.join("\n")).commands,
    );
    const lines = TextMode.textOf(ws, target.projectId).split("\n");
    const start = performance.now();
    const change = new ListChanges(ws.context()).apply(
      target,
      TextMode.opened(ws, target.projectId),
      [...lines.slice(-2), ...lines.slice(0, -2)].join("\n"),
    );
    expect(performance.now() - start).toBeLessThan(3000);
    expect(change.problems).toStrictEqual([]);
  });
});
