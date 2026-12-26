/** @file Tests for changing one field of a task at a time. */

import type { Reminder } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskLineActions,
  changeDeadline,
  changeDue,
  dateTextIn,
  dueFromPhrase,
  labelName,
  lengthText,
  moveToSection,
  projectChoices,
  reminderText,
  toggleLabel,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** A workspace with one task from a line. */
function holding(line: string): Workspace {
  const ws = new Workspace();
  ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  return ws;
}

describe("dueFromPhrase", () => {
  it.each([
    ["tomorrow 9am", "2026-12-18", "09:00", false],
    ["1/27/2027", "2027-01-27", null, false],
    ["every monday", "2026-12-21", null, true],
  ])("reads %s", (phrase, date, time, repeats) => {
    const due = dueFromPhrase(new Workspace().context(), phrase);
    expect(due).toMatchObject({ date, time });
    expect(due?.recurrence !== null).toBe(repeats);
  });

  it.each(["", "soonish", "tomorrow p1", "tomorrow or so"])(
    "does not take %j for a date",
    (phrase) => {
      expect(dueFromPhrase(new Workspace().context(), phrase)).toBeNull();
    },
  );
});

describe("changeDue", () => {
  it("keeps the repeat and the time when the day changes", () => {
    const ws = holding("Water plants every day 8am");
    const task = ws.task("Water plants");
    ws.run(changeDue(ws.context(), task, { kind: "day", date: "2026-12-30" }));
    expect(ws.task("Water plants").due).toMatchObject({
      date: "2026-12-30",
      time: "08:00",
    });
    expect(ws.task("Water plants").due?.recurrence).not.toBeNull();
  });

  it("changes only the time, and needs a day for it", () => {
    const ws = holding("Call Sam tomorrow");
    const at = { kind: "time", time: "16:15" } as const;
    ws.run(changeDue(ws.context(), ws.task("Call Sam"), at));
    expect(ws.task("Call Sam").due).toMatchObject({
      date: "2026-12-18",
      time: "16:15",
    });
    ws.run(changeDue(ws.context(), ws.task("Call Sam"), { kind: "none" }));
    expect(ws.task("Call Sam").due).toBeNull();
    expect(changeDue(ws.context(), ws.task("Call Sam"), at)).toStrictEqual([]);
  });
});

describe("changeDeadline", () => {
  it("takes the day of what was typed, and clears it", () => {
    const ws = holding("File taxes");
    const due = dueFromPhrase(ws.context(), "jan 5 at 9am");
    if (due === null) {
      throw new Error("Not read as a date");
    }
    ws.run(
      changeDeadline(ws.context(), ws.task("File taxes"), { kind: "due", due }),
    );
    expect(ws.task("File taxes").deadline).toBe("2027-01-05");
    ws.run(
      changeDeadline(ws.context(), ws.task("File taxes"), { kind: "none" }),
    );
    expect(ws.task("File taxes").deadline).toBeNull();
  });
});

describe("labels", () => {
  it("puts a new label on a task and takes it off again", () => {
    const ws = holding("Paint fence");
    ws.run(toggleLabel(ws.context(), ws.task("Paint fence"), "garden"));
    expect(ws.task("Paint fence").labels).toStrictEqual(["garden"]);
    ws.run(toggleLabel(ws.context(), ws.task("Paint fence"), "Garden"));
    expect(ws.task("Paint fence").labels).toStrictEqual([]);
  });

  it.each([
    ["@home", "home"],
    [" deep-work ", "deep-work"],
    ["two words", null],
    ["", null],
  ])("reads %j as a name", (typed, name) => {
    expect(labelName(typed)).toBe(name);
  });
});

describe("places", () => {
  it("offers no archived project, and moves a task between sections", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(new ProjectActions(ws.context()).add("Old", null));
    ws.run(
      new ProjectActions(ws.context()).setArchived(ws.projectId("Old"), true),
    );
    expect(projectChoices(ws.state).map(({ name }) => name)).toStrictEqual([
      "Inbox",
      "Home",
    ]);
    const projectId = ws.projectId("Home");
    ws.run(new ProjectActions(ws.context()).addSection(projectId, "Later"));
    const later = [...ws.state.section.keys()][0] ?? "";
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Sweep"), {
        ...NO_DEFAULTS,
        projectId,
      }),
    );
    ws.run(moveToSection(ws.context(), ws.task("Sweep"), later));
    expect(ws.task("Sweep").sectionId).toBe(later);
    ws.run(moveToSection(ws.context(), ws.task("Sweep"), null));
    expect(ws.task("Sweep").sectionId).toBeNull();
  });
});

describe("words for lengths and reminders", () => {
  it.each([
    [45, "45 minutes"],
    [60, "1 hour"],
    [90, "1 hour 30 minutes"],
    [1440, "1 day"],
    [0, "0 minutes"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(lengthText(minutes)).toBe(text);
  });

  it.each<[Reminder, string]>([
    [{ kind: "before", minutes: 30 }, "30 minutes before"],
    [{ kind: "before", minutes: 0 }, "When it starts"],
    [
      {
        kind: "at",
        due: { date: "2026-12-18", time: "09:00", recurrence: null, text: "" },
      },
      "Fri, Dec 18, 9am",
    ],
  ])("writes a reminder", (reminder, text) => {
    expect(reminderText(reminder, dateTextIn("month-first"))).toBe(text);
  });
});
