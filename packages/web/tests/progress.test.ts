/** @file Tests for changing the progress plan and for how far projects are. */

import {
  AccountSettings,
  type Command,
  type ProgressSetting,
} from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskActions,
  TaskLineActions,
  endBreak,
  projectProgress,
  setDayOff,
  setGoals,
  startBreak,
  turnOffProgress,
  turnOnProgress,
  type ActionContext,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** Run plan changes one after another, each on its own day of December. */
function plan(
  ...steps: readonly [day: number, (context: ActionContext) => Command[]][]
): ProgressSetting | null {
  let state = new Workspace().state;
  for (const [day, step] of steps) {
    const ws = new Workspace(new Date(2026, 11, day, 9));
    ws.state = state;
    ws.run(step(ws.context()));
    state = ws.state;
  }
  return new AccountSettings(state).progress();
}

describe("the plan", () => {
  it("starts with goals and weekends off", () => {
    expect(plan([18, turnOnProgress])).toStrictEqual({
      on: true,
      goals: [{ from: "2026-12-18", daily: 5, weekly: 25 }],
      daysOff: [6, 0],
      breaks: [],
    });
  });

  it("keeps goals while it is off", () => {
    const goals = plan(
      [17, turnOnProgress],
      [17, (context) => setGoals(context, 3, 0)],
      [18, turnOffProgress],
      [19, turnOnProgress],
    )?.goals;
    expect(goals).toStrictEqual([{ from: "2026-12-17", daily: 3, weekly: 0 }]);
  });

  it("keeps earlier goals for earlier days", () => {
    const goals = plan(
      [17, turnOnProgress],
      [18, (context) => setGoals(context, 8, 25)],
    )?.goals;
    expect(goals?.map(({ from, daily }) => [from, daily])).toStrictEqual([
      ["2026-12-17", 5],
      ["2026-12-18", 8],
    ]);
  });

  it("changes days off", () => {
    const setting = plan(
      [18, turnOnProgress],
      [18, (context) => setDayOff(context, 5, true)],
      [18, (context) => setDayOff(context, 0, false)],
    );
    expect(setting?.daysOff).toStrictEqual([6, 5]);
  });

  it("ends a break the day before, and forgets one that ends the day it began", () => {
    expect(
      plan([14, turnOnProgress], [15, startBreak], [18, endBreak])?.breaks,
    ).toStrictEqual([{ from: "2026-12-15", to: "2026-12-17" }]);
    expect(
      plan([14, turnOnProgress], [15, startBreak], [15, endBreak])?.breaks,
    ).toStrictEqual([]);
  });

  it("does nothing before it is turned on", () => {
    expect(plan([18, startBreak])).toBeNull();
  });
});

describe("projects", () => {
  it("count what is done, open, and late, with the busiest first", () => {
    const ws = new Workspace(new Date(2026, 11, 18, 9));
    for (const name of ["Attic", "Home", "Empty"]) {
      ws.run(new ProjectActions(ws.context()).add(name, null));
    }
    for (const line of [
      "Sweep dec 10 2026 #Home",
      "Paint #Home",
      "Sort #Attic",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Paint")));
    const home = ws.projectId("Home");
    const items = projectProgress(
      ws.state,
      [
        { day: "2026-12-18", projectId: home, count: 1 },
        { day: "2026-12-11", projectId: home, count: 4 },
      ],
      "2026-12-14",
      ws.now,
    );
    expect(
      items.map(({ project, done, open, overdue, recent }) => [
        project.name,
        done,
        open,
        overdue,
        recent,
      ]),
    ).toStrictEqual([
      ["Home", 1, 1, 1, 1],
      ["Attic", 0, 1, 0, 0],
    ]);
  });
});
