/** @file Tests for writing spoken tasks as typed lines. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import type { SpokenTask } from "../../src/sync/index.ts";
import { LineReaders } from "../../src/ui/CaptureLine.tsx";
import { SpokenLines } from "../../src/ui/spoken-lines.ts";
import type { UnfinishedLine } from "../../src/ui/unfinished-line.ts";
import {
  ListChanges,
  ProjectActions,
  ReadingContexts,
} from "../../src/workspace/index.ts";
import { Workspace, Workspaces } from "../workspace-fixtures.ts";

const TASK: SpokenTask = {
  title: "Call the vet",
  when: null,
  deadline: null,
  project: null,
  labels: [],
  priority: null,
  description: null,
  subTasks: [],
};

/** A workspace with a project, and what is spoken in it. */
class Barn {
  readonly ws = new Workspace();

  constructor() {
    this.ws.run(new ProjectActions(this.ws.context()).add("Barn", null));
  }

  /** What was said, as lines. */
  lines(tidied: boolean, ...tasks: Partial<SpokenTask>[]): SpokenLines {
    return new SpokenLines(this.ws.context(), {
      tidied,
      tasks: tasks.map((task) => ({ ...TASK, ...task })),
    });
  }
}

/** Reads lines as the panel for a new task does. */
class Lines {
  /** The task a line makes. */
  static taskOf(ws: Workspace, line: UnfinishedLine | null): Task | null {
    const context = ws.context();
    const reading = new ReadingContexts(ws.state).forLine(
      context.now,
      [],
      null,
    );
    return line === null
      ? null
      : LineReaders.of(
          context,
          reading,
          Workspaces.noDefaults,
        )(line, line.picks ?? {}).task;
  }
}

describe("SpokenLines", () => {
  it.each([
    [{}, "Call the vet"],
    [{ priority: 1 }, "Call the vet p1"],
    [{ project: "Barn", labels: ["cow"] }, "Call the vet #Barn @cow"],
    [
      { when: "tomorrow at 5pm for 30m" },
      "Call the vet tomorrow at 5pm for 30m",
    ],
    [{ deadline: "jan 27" }, "Call the vet {jan 27}"],
    [{ when: "every monday 9am" }, "Call the vet every monday 9am"],
    // What cannot be read is still seen, and a word that is no detail stays one.
    [{ when: "when it rains" }, "Call the vet when it rains"],
    [{ deadline: "the harvest" }, "Call the vet by the harvest"],
    [{ when: "tomorrow at dusk" }, "Call the vet at dusk tomorrow"],
    [{ when: "tomorrow p1" }, String.raw`Call the vet \tomorrow \p1`],
    [
      { deadline: "jan 27 5pm" },
      String.raw`Call the vet by \jan 27 \5pm {jan 27 2027}`,
    ],
    [{ title: "Plan #Barn" }, String.raw`Plan \#Barn`],
  ])("writes %j as it is typed", (said, text) => {
    const line = new Barn().lines(true, said).single(Workspaces.noDefaults);
    expect(line?.text).toBe(text);
  });

  it("lets words that nobody tidied up say when", () => {
    const line = new Barn()
      .lines(false, { title: "Call the vet tomorrow #Barn" })
      .single(Workspaces.noDefaults);
    expect(line?.text).toBe("Call the vet tomorrow #Barn");
  });

  it("adds what the page gives, unless something else was said", () => {
    const barn = new Barn();
    const { ws } = barn;
    const projectId = ws.projectId("Barn");
    ws.run(
      new ListChanges(ws.context()).apply(
        { projectId, sectionId: null, due: null, labels: [] },
        [],
        "## Loft",
      ).commands,
    );
    const sectionId = [...ws.state.section.values()][0]?.id ?? null;
    const defaults = { projectId, sectionId, due: null, labels: ["cow"] };
    expect(barn.lines(true, {}).single(defaults)?.text).toBe(
      "Call the vet #Barn /Loft @cow",
    );
    expect(
      barn.lines(true, { project: "Inbox", labels: ["cow"] }).single(defaults)
        ?.text,
    ).toBe("Call the vet #Inbox @cow");
  });

  it("goes where the page says when another project has the same name", () => {
    const barn = new Barn();
    const { ws } = barn;
    const first = ws.projectId("Barn");
    ws.run(new ProjectActions(ws.context()).add("Barn", null));
    const ids = [...ws.state.project.values()]
      .filter(({ name }) => name === "Barn")
      .map(({ id }) => id);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(first);
    for (const projectId of ids) {
      for (const project of [null, "Barn"]) {
        const line = barn
          .lines(true, { project })
          .single({ ...Workspaces.noDefaults, projectId });
        expect(Lines.taskOf(ws, line)?.projectId).toBe(projectId);
      }
    }
  });

  it("keeps the section, and the words of a title that look like one", () => {
    const barn = new Barn();
    const { ws } = barn;
    const projectId = ws.projectId("Barn");
    ws.run(
      new ListChanges(ws.context()).apply(
        { projectId, sectionId: null, due: null, labels: [] },
        [],
        "## Loft\n## Yard",
      ).commands,
    );
    const sectionId =
      [...ws.state.section.values()].find(({ name }) => name === "Yard")?.id ??
      null;
    const defaults = { projectId, sectionId, due: null, labels: [] };
    for (const project of [null, "Barn"]) {
      const said = { project, title: "Clean /Loft" };
      expect(
        Lines.taskOf(ws, barn.lines(true, said).single(defaults)),
      ).toMatchObject({ title: "Clean /Loft", projectId, sectionId });
      const text = barn.lines(true, said, {}).list(defaults);
      const plan = new ListChanges(ws.context()).apply(defaults, [], text);
      const next = new Workspace();
      next.state = ws.state;
      next.run(plan.commands);
      expect(next.task("Clean /Loft")).toMatchObject({ projectId, sectionId });
    }
  });

  it("keeps such words in a list for another project too", () => {
    const { ws } = new Barn();
    const barn = ws.projectId("Barn");
    const inbox = ws.projectId("Inbox");
    const target = { projectId: inbox, sectionId: null, due: null, labels: [] };
    const add = (projectId: string, text: string): void => {
      const to = { ...target, projectId };
      ws.run(new ListChanges(ws.context()).apply(to, [], text).commands);
    };
    add(barn, "## Loft");
    const spoken = new SpokenLines(ws.context(), {
      tidied: true,
      tasks: [{ ...TASK, title: "Clean /Loft", project: "Barn" }, TASK],
    });
    add(inbox, spoken.list(target));
    expect(ws.task("Clean /Loft")).toMatchObject({
      projectId: barn,
      sectionId: null,
    });
  });

  it("keeps words that are a section of the Inbox, for a task elsewhere", () => {
    const barn = new Barn();
    const { ws } = barn;
    const projectId = ws.projectId("Barn");
    const target = {
      projectId: ws.projectId("Inbox"),
      sectionId: null,
      due: null,
      labels: [],
    };
    ws.run(new ListChanges(ws.context()).apply(target, [], "## Loft").commands);
    const line = barn
      .lines(true, { title: "Clean /Loft" })
      .single({ ...target, projectId });
    expect(Lines.taskOf(ws, line)).toMatchObject({
      title: "Clean /Loft",
      projectId,
    });
  });

  it.each([
    ["at 5pm", "2027-02-03", "17:00"],
    ["today at 5pm", "2026-12-17", "17:00"],
    ["jan 27", "2027-01-27", null],
  ])("puts a time alone on the day of the page: %s", (when, date, time) => {
    const barn = new Barn();
    const due = {
      date: "2027-02-03",
      time: null,
      recurrence: null,
      text: "feb 3 2027",
    };
    const line = barn
      .lines(true, { when })
      .single({ ...Workspaces.noDefaults, due });
    expect(Lines.taskOf(barn.ws, line)).toMatchObject({
      title: "Call the vet",
      due: { date, time },
    });
  });

  it("gives each task of a list the day it is added to", () => {
    const { ws } = new Barn();
    const due = {
      date: "2027-02-03",
      time: null,
      recurrence: null,
      text: "feb 3 2027",
    };
    const target = {
      projectId: ws.projectId("Inbox"),
      sectionId: null,
      due,
      labels: [],
    };
    ws.run(
      new ListChanges(ws.context()).apply(target, [], "Mow\nRake tomorrow")
        .commands,
    );
    expect(ws.task("Mow").due).toStrictEqual(due);
    expect(ws.task("Rake").due?.date).not.toBe(due.date);
  });

  it("is a list for several, which reads back as the same tasks", () => {
    const { ws } = new Barn();
    const lines = new SpokenLines(ws.context(), {
      tidied: true,
      tasks: [
        { ...TASK, description: "Ask for Ann", subTasks: ["Find the number"] },
        { ...TASK, title: "Buy hay", project: "Barn" },
      ],
    });
    expect(lines.single(Workspaces.noDefaults)).toBeNull();
    const text = lines.list({
      ...Workspaces.noDefaults,
      projectId: ws.projectId("Inbox"),
    });
    expect(text).toBe(
      "Call the vet\n  > Ask for Ann\n  Find the number\nBuy hay #Barn",
    );
    const target = {
      projectId: ws.projectId("Inbox"),
      sectionId: null,
      due: null,
      labels: [],
    };
    const { commands } = new ListChanges(ws.context()).apply(target, [], text);
    ws.run(commands);
    expect(ws.task("Find the number").parentId).toBe(
      ws.task("Call the vet").id,
    );
    expect(ws.task("Buy hay").projectId).toBe(ws.projectId("Barn"));
  });
});
