/** @file Tests for writing spoken tasks as typed lines. */

import { describe, expect, it } from "vitest";

import type { SpokenTask } from "../../src/sync/index.ts";
import { SpokenLines } from "../../src/ui/spoken-lines.ts";
import { ListChanges, ProjectActions } from "../../src/workspace/index.ts";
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
        { projectId, sectionId: null, dueToday: false, labels: [] },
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
    const text = lines.list();
    expect(text).toBe(
      "Call the vet\n  > Ask for Ann\n  Find the number\nBuy hay #Barn",
    );
    const target = {
      projectId: ws.projectId("Inbox"),
      sectionId: null,
      dueToday: false,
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
