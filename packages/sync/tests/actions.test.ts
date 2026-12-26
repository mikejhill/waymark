/** @file Tests for the command builders behind each user action. */

import { TaskLineParser } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  addLabel,
  addProject,
  addSection,
  addTask,
  addView,
  editTaskLine,
  lineContextFor,
  rename,
  restore,
  setPriority,
  toggleComplete,
  trash,
  updateTask,
  withChange,
} from "../src/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace.ts";

describe("addTask", () => {
  it("puts a plain task in the Inbox with default priority", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Buy milk"), NO_DEFAULTS));
    expect(ws.task("Buy milk")).toMatchObject({
      projectId: "inbox",
      priority: 4,
      due: null,
      sectionId: null,
    });
  });

  it("applies every part of the line: project, section, labels, priority, and date", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addSection(ws.context(), ws.projectId("Home"), "Errands"));
    ws.run(
      addTask(
        ws.context(),
        ws.draft("Pay rent tomorrow #Home /Errands @bills p1"),
        NO_DEFAULTS,
      ),
    );
    const task = ws.task("Pay rent");
    expect(task).toMatchObject({
      projectId: ws.projectId("Home"),
      priority: 1,
      labels: ["bills"],
    });
    expect(task.sectionId).not.toBeNull();
    expect(task.due?.date).toBe("2026-12-18");
  });

  it("creates missing labels once and reuses existing ones regardless of case", () => {
    const ws = new Workspace();
    ws.run(addLabel(ws.context(), "Bills"));
    const commands = ws.run(
      addTask(ws.context(), ws.draft("Pay @bills @home @Home"), NO_DEFAULTS),
    );
    expect(
      commands.filter(
        (command) => command.type === "put" && command.target.kind === "label",
      ),
    ).toHaveLength(1);
    expect(ws.task("Pay").labels).toStrictEqual(["Bills", "home"]);
  });

  it("uses the view's project, section, label, and date defaults", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Work", null));
    const projectId = ws.projectId("Work");
    ws.run(addSection(ws.context(), projectId, "Later"));
    const sectionId = [...ws.state.section.values()][0]?.id ?? null;
    ws.run(
      addTask(ws.context(), ws.draft("Draft memo"), {
        projectId,
        sectionId,
        due: "today",
        labels: ["focus"],
      }),
    );
    expect(ws.task("Draft memo")).toMatchObject({
      projectId,
      sectionId,
      labels: ["focus"],
    });
    expect(ws.task("Draft memo").due).toMatchObject({
      date: "2026-12-17",
      text: "today",
    });
  });

  it("finds a bare /section in the view's project", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    const projectId = ws.projectId("Home");
    ws.run(addSection(ws.context(), projectId, "Garden"));
    const draft = TaskLineParser.parse(
      "Weed beds /Garden",
      lineContextFor(ws.state, ws.now, [], projectId),
    );
    ws.run(addTask(ws.context(), draft, { ...NO_DEFAULTS, projectId }));
    expect(ws.task("Weed beds").sectionId).toBe(
      [...ws.state.section.values()][0]?.id,
    );
  });

  it("drops the view's section when the line names another project", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Work", null));
    ws.run(addProject(ws.context(), "Home", null));
    const projectId = ws.projectId("Work");
    ws.run(addSection(ws.context(), projectId, "Later"));
    const sectionId = [...ws.state.section.values()][0]?.id ?? null;
    ws.run(
      addTask(ws.context(), ws.draft("Fix sink #Home"), {
        ...NO_DEFAULTS,
        projectId,
        sectionId,
      }),
    );
    expect(ws.task("Fix sink")).toMatchObject({
      projectId: ws.projectId("Home"),
      sectionId: null,
    });
  });

  it("adds sub-tasks under their parent, without the view's date, in order", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Trip"), NO_DEFAULTS));
    const parent = ws.task("Trip");
    const placement = { parentId: parent.id };
    ws.run(
      addTask(
        ws.context(),
        ws.draft("Book hotel"),
        { ...NO_DEFAULTS, due: "today" },
        placement,
      ),
    );
    ws.run(addTask(ws.context(), ws.draft("Pack"), NO_DEFAULTS, placement));
    expect(ws.task("Book hotel")).toMatchObject({
      parentId: parent.id,
      due: null,
    });
    expect(ws.task("Book hotel").order < ws.task("Pack").order).toBe(true);
  });
});

describe("next week", () => {
  it("starts on the first day of the account's calendar", () => {
    const ws = new Workspace();
    const line = (): string | undefined =>
      TaskLineParser.parse("Plan next week", lineContextFor(ws.state, ws.now))
        .due?.date;
    const monthFirst = line();
    ws.state = withChange(ws.state, {
      kind: "setting",
      id: "dateFormat",
      entity: {
        id: "dateFormat",
        value: "day-first",
        createdAt: ws.now.toISOString(),
        updatedAt: ws.now.toISOString(),
        deletedAt: null,
      },
    });
    expect([monthFirst, line()]).toStrictEqual(["2026-12-20", "2026-12-21"]);
  });
});

describe("editTaskLine", () => {
  it("replaces every field from the edited line", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(
      addTask(
        ws.context(),
        ws.draft("Pay rent p1 @bills tomorrow"),
        NO_DEFAULTS,
      ),
    );
    const task = ws.task("Pay rent");
    ws.run(
      editTaskLine(
        ws.context(),
        task,
        ws.draft("Pay rent early #Home for 30m"),
      ),
    );
    expect(ws.task("Pay rent early")).toMatchObject({
      projectId: ws.projectId("Home"),
      priority: 4,
      labels: [],
      due: null,
      durationMinutes: 30,
    });
  });

  it("writes only what was edited in the line as it was shown", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addTask(ws.context(), ws.draft("Pay rent p2"), NO_DEFAULTS));
    const shown = ws.draft("Pay rent p2");
    // Meanwhile another device changes its priority and its date.
    ws.run(
      updateTask(ws.context(), ws.task("Pay rent"), {
        priority: 1,
        deadline: "2027-01-05",
      }),
    );
    const edit = (from: string, line: string): number =>
      ws.run(editTaskLine(ws.context(), ws.task(from), ws.draft(line), shown))
        .length;
    edit("Pay rent", "Pay the rent p2");
    expect(ws.task("Pay the rent")).toMatchObject({
      priority: 1,
      deadline: "2027-01-05",
    });
    edit("Pay the rent", "Pay rent p2 #Home");
    expect(ws.task("Pay the rent")).toMatchObject({
      priority: 1,
      projectId: ws.projectId("Home"),
    });
    expect(
      editTaskLine(ws.context(), ws.task("Pay the rent"), shown, shown),
    ).toStrictEqual([]);
  });

  it("moves sub-tasks along when the project changes", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addTask(ws.context(), ws.draft("Trip"), NO_DEFAULTS));
    ws.run(
      addTask(ws.context(), ws.draft("Pack"), NO_DEFAULTS, {
        parentId: ws.task("Trip").id,
      }),
    );
    ws.run(editTaskLine(ws.context(), ws.task("Trip"), ws.draft("Trip #Home")));
    expect(ws.task("Pack").projectId).toBe(ws.projectId("Home"));
  });

  it("detaches a sub-task that moves to another project", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addTask(ws.context(), ws.draft("Trip"), NO_DEFAULTS));
    ws.run(
      addTask(ws.context(), ws.draft("Pack"), NO_DEFAULTS, {
        parentId: ws.task("Trip").id,
      }),
    );
    ws.run(editTaskLine(ws.context(), ws.task("Pack"), ws.draft("Pack #Home")));
    expect(ws.task("Pack")).toMatchObject({
      projectId: ws.projectId("Home"),
      parentId: null,
    });
  });
});

describe("projects with the same name", () => {
  /** Two projects called Trip, the first one shared. */
  function twins(): { ws: Workspace; shared: string; own: string } {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Trip", null));
    const shared = ws.projectId("Trip");
    ws.state = withChange(ws.state, {
      kind: "member",
      id: "m1",
      entity: {
        id: "m1",
        projectId: shared,
        userId: "u2",
        name: "Ana",
        role: "editor",
        createdAt: "2026-12-01T09:00:00.000Z",
        updatedAt: "2026-12-01T09:00:00.000Z",
        deletedAt: null,
      },
    });
    ws.run(addProject(ws.context(), "Trip", null));
    const own =
      [...ws.state.project.values()].find(
        ({ id, name }) => name === "Trip" && id !== shared,
      )?.id ?? "";
    return { ws, shared, own };
  }

  it("puts a new task in the one nobody else sees", () => {
    const { ws, own } = twins();
    ws.run(addTask(ws.context(), ws.draft("Doctor #Trip"), NO_DEFAULTS));
    expect(ws.task("Doctor").projectId).toBe(own);
  });

  it("puts a new task in the one that is open", () => {
    const { ws, shared } = twins();
    const defaults = { ...NO_DEFAULTS, projectId: shared };
    ws.run(addTask(ws.context(), ws.draft("Tickets #Trip"), defaults));
    expect(ws.task("Tickets").projectId).toBe(shared);
  });

  it("offers the sections and people of the one it means", () => {
    const { ws, shared, own } = twins();
    ws.run(addSection(ws.context(), shared, "Tickets"));
    ws.run(addSection(ws.context(), own, "Packing"));
    const context = lineContextFor(ws.state, ws.now);
    expect(context.sections.get("trip")).toStrictEqual(["Packing"]);
    expect(context.people?.get("trip")).toBeUndefined();
    const open = lineContextFor(ws.state, ws.now, [], shared);
    expect(open.sections.get("trip")).toStrictEqual(["Tickets"]);
    expect(open.sections.get("")).toStrictEqual(["Tickets"]);
    expect(open.people?.get("trip")).toStrictEqual(["Ana", "me"]);
  });

  it("leaves a task where it is when its line is edited", () => {
    const { ws, shared } = twins();
    const defaults = { ...NO_DEFAULTS, projectId: shared };
    ws.run(addTask(ws.context(), ws.draft("Tickets"), defaults));
    const task = ws.task("Tickets");
    ws.run(editTaskLine(ws.context(), task, ws.draft("Buy tickets #Trip")));
    expect(ws.task("Buy tickets").projectId).toBe(shared);
  });
});

describe("simple actions", () => {
  it("sets priority and other fields", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Task"), NO_DEFAULTS));
    ws.run(setPriority(ws.context(), ws.task("Task"), 2));
    ws.run(updateTask(ws.context(), ws.task("Task"), { description: "Notes" }));
    expect(ws.task("Task")).toMatchObject({
      priority: 2,
      description: "Notes",
    });
  });

  it("completes and reopens a task", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Task"), NO_DEFAULTS));
    ws.run(toggleComplete(ws.context(), ws.task("Task")));
    expect(ws.task("Task").completedAt).not.toBeNull();
    ws.run(toggleComplete(ws.context(), ws.task("Task")));
    expect(ws.task("Task").completedAt).toBeNull();
  });

  it("trashes and restores a task", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Task"), NO_DEFAULTS));
    const id = ws.task("Task").id;
    ws.run(trash(ws.context(), "task", id));
    expect(ws.task("Task").deletedAt).not.toBeNull();
    ws.run(restore(ws.context(), "task", id));
    expect(ws.task("Task").deletedAt).toBeNull();
  });

  it("orders new projects after their siblings and renames them", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "A", null));
    ws.run(addProject(ws.context(), "B", null));
    const a = ws.state.project.get(ws.projectId("A"));
    const b = ws.state.project.get(ws.projectId("B"));
    expect((a?.order ?? "") < (b?.order ?? "")).toBe(true);
    ws.run(rename(ws.context(), "project", ws.projectId("A"), "Alpha"));
    expect(ws.projectId("Alpha")).not.toBe("");
  });

  it("saves a view with its query", () => {
    const ws = new Workspace();
    ws.run(addView(ws.context(), "Focus", "today & p1"));
    expect(
      [...ws.state.view.values()].map((view) => [view.name, view.query]),
    ).toStrictEqual([["Focus", "today & p1"]]);
  });

  it("does nothing when the label already exists", () => {
    const ws = new Workspace();
    ws.run(addLabel(ws.context(), "home"));
    expect(addLabel(ws.context(), "Home")).toStrictEqual([]);
  });
});
