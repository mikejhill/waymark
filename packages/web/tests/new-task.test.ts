/** @file Tests for a task put together from its line, its fields, and its sub-tasks. */

import { TaskLineParser, type Task, type TaskDraft } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  beginLine,
  settle,
  wordOffsets,
  changeDue,
  newTask,
  newTaskSoFar,
  pick,
  picksIn,
  without,
  ReadingContexts,
  type LineText,
  type Picks,
  type ReadLine,
  type Wording,
} from "../src/workspace/index.ts";
import { INBOX } from "./fakes.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** A workspace with a project "Home" that has a section "Garden". */
function home(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  ws.run(
    new ProjectActions(ws.context()).addSection(ws.projectId("Home"), "Garden"),
  );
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
  { text, disabled, written }: LineText,
  { projectId }: Picks,
): TaskDraft {
  return TaskLineParser.parse(text, {
    ...new ReadingContexts(ws.state).forLine(
      ws.context().now,
      [],
      projectId ?? null,
    ),
    disabled,
    written,
  });
}

/** What words are written with. */
function wordingOf(ws: Workspace): Wording {
  const { state, now } = ws.context();
  return {
    state,
    now,
    context: new ReadingContexts(state).forLine(now, [], null),
  };
}

/** Reads lines as the add panel does. */
function reader(ws: Workspace): ReadLine {
  return (line, picks) => {
    const draft = read(ws, line, picks);
    return {
      tokens: draft.tokens,
      task: newTaskSoFar(ws.context(), draft, NO_DEFAULTS, picks),
    };
  };
}

/** Pick a field for a line. */
function picked(
  ws: Workspace,
  text: string,
  change: Picks,
  picks: Picks = {},
): ReturnType<typeof pick> {
  const line = { text, disabled: [] };
  return pick(line, picks, change, reader(ws), wordingOf(ws));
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
    expect([...task.labels].sort()).toStrictEqual(["leaves", "yard"]);
  });

  it("does not assign someone who is not in the project", () => {
    const ws = home();
    expect(
      soFar(ws, ws.draft("x"), { assigneeId: "ann" }).assigneeId,
    ).toBeNull();
  });
});

describe("pick", () => {
  it("writes the value in the place where the line said another", () => {
    const { line, picks } = picked(home(), "Rake p1 the leaves", {
      priority: 3,
    });
    expect(line.text).toBe("Rake p3 the leaves");
    expect(picks).toStrictEqual({});
  });

  it("writes the value at the end of a line that said nothing of it", () => {
    const ws = home();
    const { line, picks } = picked(ws, "Rake", {
      projectId: ws.projectId("Home"),
    });
    expect(line).toMatchObject({ text: "Rake #Home ", written: [5] });
    expect(picks).toStrictEqual({});
  });

  it("takes the words away when the value is taken away", () => {
    const { line } = picked(home(), "Rake tomorrow the leaves", { due: null });
    expect(line.text).toBe("Rake the leaves");
  });

  it("adds and takes out one label among others", () => {
    const ws = home();
    ws.run(new LabelNames(ws.context()).add("yard"));
    const more = picked(ws, "Rake @leaves today", {
      labels: ["leaves", "yard"],
    });
    expect(more.line.text).toBe("Rake @leaves today @yard ");
    const fewer = picked(ws, more.line.text, { labels: ["yard"] });
    expect(fewer.line.text.trim()).toBe("Rake today @yard");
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
    ws.run(new ProjectActions(ws.context()).add("Home Garden", null));
    const { line, picks } = picked(ws, "Rake #Home p1 Garden", { priority: 4 });
    expect(soFar(ws, read(ws, line, picks), picks)).toMatchObject({
      title: "Rake Garden",
      projectId: ws.projectId("Home"),
      priority: 4,
    });
  });

  it("does not let a name count that only the picked project knows", () => {
    const ws = home();
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Home"),
        "Garage",
      ),
    );
    ws.run(
      new ProjectActions(ws.context()).addSection(ws.projectId("Home"), "Shed"),
    );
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
    expect(soFar(ws, read(ws, line, picks), picks)).toMatchObject({
      title: "Call Sam",
      due: { date: "2026-12-21", time: "09:00" },
      durationMinutes: 30,
    });
    expect(picks).toStrictEqual({});
  });

  it("keeps the project a line named when a section of it is picked", () => {
    const ws = home();
    const { line, picks } = picked(ws, "Rake #Home", {
      sectionId: garden(ws),
    });
    expect(line.text).toBe("Rake #Home /Garden ");
    expect(picks).toStrictEqual({});
  });

  it("leaves the section of the project before", () => {
    const ws = home();
    ws.run(new ProjectActions(ws.context()).add("Office", null));
    const { line, picks } = picked(ws, "Rake #Home /Garden", {
      projectId: ws.projectId("Office"),
    });
    expect(line.text.trim()).toBe("Rake #Office");
    expect(picks).toStrictEqual({});
  });

  it("keeps beside the line what no words can say", () => {
    const ws = home();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    const twins = [...ws.state.project.values()].filter(
      ({ name }) => name === "Home",
    );
    const results = twins.map(({ id }) => {
      const { line, picks } = picked(ws, "Rake", { projectId: id });
      return soFar(ws, read(ws, line, picks), picks).projectId;
    });
    expect(results).toStrictEqual(twins.map(({ id }) => id));
  });
});

describe("beginLine", () => {
  it("says the place, day, and labels a view gives", () => {
    const ws = home();
    const given = newTaskSoFar(
      ws.context(),
      ws.draft(""),
      {
        projectId: ws.projectId("Home"),
        sectionId: garden(ws),
        due: "today",
        labels: ["chores"],
      },
      {},
    );
    const { line, picks } = beginLine(reader(ws), given, wordingOf(ws));
    expect(line.text).toBe("today #Home /Garden @chores ");
    expect(picks).toStrictEqual({});
  });

  it("names the Inbox too", () => {
    const ws = home();
    const given = newTaskSoFar(ws.context(), ws.draft(""), NO_DEFAULTS, {});
    const { line } = beginLine(reader(ws), given, wordingOf(ws));
    expect(line.text).toBe("#Inbox ");
  });
});

describe("without", () => {
  it("keeps the words that were kept as text where they are now", () => {
    const ws = home();
    const text = "p1 Read Monday Memo @work";
    const { tokens } = ws.draft(text);
    const taken = tokens.filter(({ kind }) => kind !== "due");
    expect(without({ text, disabled: [8] }, taken)).toStrictEqual({
      text: "Read Monday Memo",
      disabled: [5],
      written: [],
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

describe("settle", () => {
  /** What stays of a line whose picked words are between brackets, once something is typed. */
  const left = (marked: string, typing = false): string => {
    const ws = home();
    ws.run(new ProjectActions(ws.context()).add("Office", null));
    const written: number[] = [];
    let text = "";
    for (const part of marked.split(/(\[[^\]]*\])/)) {
      const words = part.replace(/^\[|\]$/g, "");
      if (words !== part) {
        written.push(...wordOffsets({ start: text.length, text: words }));
      }
      text += words;
    }
    const line = { text, disabled: [], written };
    const caret = typing ? text.indexOf(" today") : undefined;
    return settle(line, (each) => read(ws, each, {}).tokens, caret).line.text;
  };

  it("lets a typed value take the place of the one a page gave", () => {
    expect(left("Call Sam fri [today] ")).toBe("Call Sam fri ");
    expect(left("[tomorrow] Call Sam today")).toBe("Call Sam today");
    expect(left("Rake p1 [p3]")).toBe("Rake p1 ");
  });

  it("waits while a word that would count is being typed", () => {
    expect(left("Buy fri [today] ", true)).toBe("Buy fri today ");
  });

  it("keeps the picked day for a time typed beside it, or apart from it", () => {
    expect(left("Call Sam [tomorrow] at 5pm")).toBe("Call Sam tomorrow at 5pm");
    expect(left("Call at 5pm with Sam [tomorrow] ")).toBe(
      "Call at 5pm tomorrow with Sam ",
    );
  });

  it("lets a day typed after that time take the place of the picked one", () => {
    expect(left("Call Sam [tomorrow] at 5pm friday ")).toBe(
      "Call Sam at 5pm friday ",
    );
  });

  it("leaves the caret between the same words", () => {
    const ws = home();
    const text = "Call at 5pm w fri #Home";
    const line = { text, disabled: [], written: [14] };
    const { line: next, caret } = settle(
      line,
      (each) => read(ws, each, {}).tokens,
      13,
    );
    expect(next.text).toBe("Call at 5pm fri w #Home");
    expect(next.written).toStrictEqual([12]);
    expect(next.text.slice(0, caret)).toBe("Call at 5pm fri w");
  });

  it("takes the section along with its project", () => {
    expect(left("Rake #Office [#Home] [/Garden] ")).toBe("Rake #Office ");
  });

  it("keeps what stands beside other values, and what nobody replaced", () => {
    expect(left("Rake @leaves [@yard] [today]")).toBe(
      "Rake @leaves @yard today",
    );
  });
});
