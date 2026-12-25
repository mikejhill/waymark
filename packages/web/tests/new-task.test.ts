/** @file Tests for a task put together from its line, its fields, and its sub-tasks. */

import { describe, expect, it } from "vitest";

import { parseTaskLine, type Task, type TaskDraft } from "@waymark/core";

import {
  addProject,
  addSection,
  changeDue,
  newTask,
  newTaskSoFar,
  pick,
  picksIn,
  without,
  lineContextFor,
  type LineText,
  type Picks,
} from "../src/workspace/index.js";
import { INBOX } from "./fakes.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** A workspace with a project "Home" that has a section "Garden". */
function home(): Workspace {
  const ws = new Workspace();
  ws.run(addProject(ws.context(), "Home", null));
  ws.run(addSection(ws.context(), ws.projectId("Home"), "Garden"));
  return ws;
}

/** The id of the one section there is. */
function garden(ws: Workspace): string {
  return [...ws.state.section.values()][0]?.id ?? "";
}

/** The task a draft and picks make so far. */
function soFar(ws: Workspace, draft: TaskDraft, picks: Picks = {}): Task {
  const task = newTaskSoFar(ws.context(), draft, NO_DEFAULTS, picks);
  if (task === null) {
    throw new Error("No task");
  }
  return task;
}

/** Read a line in which some words are kept as text. */
function read(
  ws: Workspace,
  { text, disabled }: LineText,
  { projectId }: Picks,
): TaskDraft {
  return parseTaskLine(text, {
    ...lineContextFor(ws.state, ws.context().now, [], projectId ?? null),
    disabled,
  });
}

/** Pick a field beside a line. */
function picked(
  ws: Workspace,
  text: string,
  change: Picks,
  picks: Picks = {},
): ReturnType<typeof pick> {
  const draft = ws.draft(text);
  return pick(
    { text, disabled: [] },
    (line, beside) => read(ws, line, beside).tokens,
    picks,
    soFar(ws, draft, picks),
    change,
  );
}

describe("newTaskSoFar", () => {
  it("shows what the view gives until something else is said", () => {
    const ws = home();
    const defaults = {
      projectId: ws.projectId("Home"),
      sectionId: null,
      due: "today",
      labels: ["chores"],
    } as const;
    const task = newTaskSoFar(ws.context(), ws.draft(""), defaults, {});
    expect(task).toMatchObject({
      projectId: ws.projectId("Home"),
      priority: 4,
      labels: ["chores"],
      due: { date: "2026-12-17" },
    });
  });

  it("lets what is picked replace what the view gives", () => {
    const ws = home();
    const defaults = { ...NO_DEFAULTS, due: "today", labels: ["a"] } as const;
    const task = newTaskSoFar(ws.context(), ws.draft("x"), defaults, {
      due: null,
      labels: ["b"],
      priority: 2,
      projectId: ws.projectId("Home"),
      sectionId: garden(ws),
    });
    expect(task).toMatchObject({
      due: null,
      labels: ["b"],
      priority: 2,
      projectId: ws.projectId("Home"),
      sectionId: garden(ws),
    });
  });

  it("lets what is typed after a pick count", () => {
    const ws = home();
    const task = soFar(ws, ws.draft("Rake p1 tomorrow @leaves #Home"), {
      priority: 3,
      labels: ["yard"],
      deadline: "2026-12-30",
      projectId: INBOX.id,
    });
    expect(task).toMatchObject({
      priority: 1,
      deadline: "2026-12-30",
      due: { date: "2026-12-18" },
      projectId: ws.projectId("Home"),
      sectionId: null,
    });
    expect([...task.labels].sort()).toEqual(["leaves", "yard"]);
  });

  it("does not assign someone who is not in the project", () => {
    const ws = home();
    expect(
      soFar(ws, ws.draft("x"), { assigneeId: "ann" }).assigneeId,
    ).toBeNull();
  });
});

describe("pick", () => {
  it("takes what the line said of a field out of it", () => {
    const { line, picks } = picked(home(), "Rake p1 the leaves", {
      priority: 3,
    });
    expect(line.text).toBe("Rake the leaves");
    expect(picks).toEqual({ priority: 3 });
  });

  it("does not let a word count that meant nothing before the pick", () => {
    const ws = home();
    const { line, picks } = picked(ws, "Rake p1 the p2 leaves p4", {
      priority: 3,
    });
    expect(soFar(ws, read(ws, line, picks), picks)).toMatchObject({
      title: "Rake the p2 leaves p4",
      priority: 3,
    });
  });

  it("does not make a longer project name of words that come together", () => {
    const ws = home();
    ws.run(addProject(ws.context(), "Home Garden", null));
    const { line, picks } = picked(ws, "Rake #Home p1 Garden", { priority: 3 });
    expect(soFar(ws, read(ws, line, picks), picks)).toMatchObject({
      title: "Rake Garden",
      projectId: ws.projectId("Home"),
      priority: 3,
    });
  });

  it("does not let a name count that only the picked project knows", () => {
    const ws = home();
    ws.run(addSection(ws.context(), ws.projectId("Home"), "Garage"));
    ws.run(addSection(ws.context(), ws.projectId("Home"), "Shed"));
    const shed = [...ws.state.section.values()].find(
      ({ name }) => name === "Shed",
    );
    const { line, picks } = picked(ws, "Rake #Home /Garden /Garage", {
      sectionId: shed?.id ?? "",
    });
    expect(soFar(ws, read(ws, line, picks), picks)).toMatchObject({
      title: "Rake /Garage",
      sectionId: shed?.id,
    });
  });

  it("keeps the time and length a line gave when only the day is picked", () => {
    const ws = home();
    const text = "Call Sam tomorrow 9am for 30m";
    const task = soFar(ws, ws.draft(text));
    const change = picksIn(
      changeDue(ws.context(), task, { kind: "day", date: "2026-12-21" }),
    );
    const { line, picks } = picked(ws, text, change);
    expect(line.text).toBe("Call Sam");
    expect(picks).toMatchObject({
      due: { date: "2026-12-21", time: "09:00" },
      durationMinutes: 30,
    });
  });

  it("keeps the project a line named when a section of it is picked", () => {
    const ws = home();
    const { line, picks } = picked(ws, "Rake #Home", {
      sectionId: garden(ws),
    });
    expect(line.text).toBe("Rake");
    expect(picks).toEqual({
      projectId: ws.projectId("Home"),
      sectionId: garden(ws),
    });
  });

  it("leaves the section of the project before", () => {
    const ws = home();
    const { picks } = picked(
      ws,
      "Rake",
      { projectId: INBOX.id },
      { projectId: ws.projectId("Home"), sectionId: garden(ws) },
    );
    expect(picks).toEqual({ projectId: INBOX.id, sectionId: null });
  });
});

describe("without", () => {
  it("keeps the words that were kept as text where they are now", () => {
    const ws = home();
    const text = "p1 Read Monday Memo @work";
    const { tokens } = ws.draft(text);
    const taken = tokens.filter(({ kind }) => kind !== "due");
    expect(without({ text, disabled: [8] }, taken)).toEqual({
      text: "Read Monday Memo",
      disabled: [5],
    });
  });
});

describe("newTask", () => {
  it("adds sub-tasks under the task, in order, with what their lines say", () => {
    const ws = home();
    ws.run(
      newTask(ws.context(), ws.draft("Plant a tree"), NO_DEFAULTS, {
        description: "An *oak*",
        picks: { projectId: ws.projectId("Home"), sectionId: garden(ws) },
        subTasks: ["Dig a hole p1 @digging", "Water it @digging #Home"],
      }),
    );
    const parent = ws.task("Plant a tree");
    const dig = ws.task("Dig a hole");
    const water = ws.task("Water it #Home");
    expect(parent).toMatchObject({
      description: "An *oak*",
      sectionId: garden(ws),
    });
    expect(dig).toMatchObject({
      parentId: parent.id,
      priority: 1,
      projectId: parent.projectId,
      sectionId: garden(ws),
    });
    expect(water.parentId).toBe(parent.id);
    expect(water.order > dig.order).toBe(true);
    expect(ws.state.label.size).toBe(1);
  });

  it("adds it in the section asked for, unless another project is picked", () => {
    const ws = home();
    const defaults = { ...NO_DEFAULTS, projectId: ws.projectId("Home") };
    const add = (title: string, picks: Picks): void => {
      ws.run(
        newTask(ws.context(), ws.draft(title), defaults, {
          description: "",
          picks,
          subTasks: [],
          sectionId: garden(ws),
        }),
      );
    };
    add("Here", {});
    add("There", { projectId: INBOX.id, sectionId: null });
    expect(ws.task("Here").sectionId).toBe(garden(ws));
    expect(ws.task("There")).toMatchObject({
      projectId: INBOX.id,
      sectionId: null,
    });
  });
});
