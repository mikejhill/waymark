/** @file Tests for renaming and deleting labels along with their names on tasks. */

import type { Label } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  addLabel,
  addProject,
  addTask,
  deleteLabel,
  live,
  renameLabel,
  tasksLabeled,
  trash,
  updateTask,
  withChange,
} from "../src/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace.ts";

/** A workspace with tasks written as lines. */
function seeded(...lines: string[]): Workspace {
  const ws = new Workspace();
  ws.run(addProject(ws.context(), "Trip", null));
  for (const line of lines) {
    ws.run(addTask(ws.context(), ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

/** The live label with a name. */
function label(ws: Workspace, name: string): Label {
  const found = live(ws.state.label).find((each) => each.name === name);
  if (found === undefined) {
    throw new Error(`No label named ${name}`);
  }
  return found;
}

/** Put a project in a team, and add a label of the team's. */
function inTeam(ws: Workspace, projectName: string, labelName: string): Label {
  const project = ws.state.project.get(ws.projectId(projectName));
  const model = [...ws.state.label.values()][0];
  if (project === undefined || model === undefined) {
    throw new Error("Nothing to put in a team");
  }
  const entity = {
    ...model,
    id: "team-label",
    name: labelName,
    teamId: "crew",
  };
  ws.state = withChange(
    withChange(ws.state, {
      kind: "project",
      id: project.id,
      entity: { ...project, teamId: "crew" },
    }),
    { kind: "label", id: entity.id, entity },
  );
  return entity;
}

describe("renameLabel", () => {
  it("renames the label and its name on tasks, whatever the case", () => {
    const ws = seeded("Tent @gear @wet", "Read @quiet");
    ws.run(
      updateTask(ws.context(), ws.task("Tent"), { labels: ["GEAR", "wet"] }),
    );
    ws.run(renameLabel(ws.context(), label(ws, "gear"), "Kit"));
    expect(ws.task("Tent").labels).toStrictEqual(["Kit", "wet"]);
    expect(ws.task("Read").labels).toStrictEqual(["quiet"]);
    expect(label(ws, "Kit").name).toBe("Kit");
  });

  it("refuses the name of another label", () => {
    const ws = seeded("Tent @gear", "Rope @kit");
    expect(() =>
      ws.run(renameLabel(ws.context(), label(ws, "gear"), "Kit")),
    ).toThrow("already exists");
  });
});

describe("deleteLabel", () => {
  it("takes the label off its tasks and leaves their other labels", () => {
    const ws = seeded("Tent @gear @wet", "Rope @gear");
    ws.run(deleteLabel(ws.context(), label(ws, "gear")));
    expect(ws.task("Tent").labels).toStrictEqual(["wet"]);
    expect(ws.task("Rope").labels).toStrictEqual([]);
    expect(live(ws.state.label).map(({ name }) => name)).toStrictEqual(["wet"]);
  });

  it("deletes a label no task has", () => {
    const ws = seeded();
    ws.run(addLabel(ws.context(), "spare"));
    expect(deleteLabel(ws.context(), label(ws, "spare"))).toHaveLength(1);
  });
});

describe("tasksLabeled", () => {
  it("tells a team's label from the user's own with the same name", () => {
    const ws = seeded("Tent @gear #Trip", "Rope @gear");
    const own = label(ws, "gear");
    const shared = inTeam(ws, "Trip", "gear");
    expect(tasksLabeled(ws.state, own).map(({ title }) => title)).toStrictEqual(
      ["Rope"],
    );
    expect(
      tasksLabeled(ws.state, shared).map(({ title }) => title),
    ).toStrictEqual(["Tent"]);
  });

  it("finds a team's label on other tasks only when no other team has it", () => {
    const ws = seeded("Tent @gear #Trip", "Rope @gear");
    const shared = inTeam(ws, "Trip", "gear");
    ws.run(trash(ws.context(), "label", label(ws, "gear").id));
    const titles = (): string[] =>
      tasksLabeled(ws.state, shared).map(({ title }) => title);
    expect(titles()).toStrictEqual(["Tent", "Rope"]);
    const entity = { ...shared, id: "other-label", teamId: "club" };
    ws.state = withChange(ws.state, { kind: "label", id: entity.id, entity });
    expect(titles()).toStrictEqual(["Tent"]);
  });
});
