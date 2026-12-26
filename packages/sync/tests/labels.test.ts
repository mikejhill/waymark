/** @file Tests for renaming and deleting labels along with their names on tasks. */

import type { Label } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  LabelActions,
  Lookup,
  LabelUses,
  EntityActions,
  WorkspaceStates,
} from "../src/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace.ts";

/** Makes workspaces with labels, and finds them. */
class Labels {
  /** A workspace with tasks written as lines. */
  static seeded(...lines: string[]): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    return ws;
  }

  /** The live label with a name. */
  static label(ws: Workspace, name: string): Label {
    const found = Lookup.live(ws.state.label).find(
      (each) => each.name === name,
    );
    if (found === undefined) {
      throw new Error(`No label named ${name}`);
    }
    return found;
  }

  /** Put a project in a team, and add a label of the team's. */
  static inTeam(ws: Workspace, projectName: string, labelName: string): Label {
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
    ws.state = WorkspaceStates.withChange(
      WorkspaceStates.withChange(ws.state, {
        kind: "project",
        id: project.id,
        entity: { ...project, teamId: "crew" },
      }),
      { kind: "label", id: entity.id, entity },
    );
    return entity;
  }
}

describe("renameLabel", () => {
  it("renames the label and its name on tasks, whatever the case", () => {
    const ws = Labels.seeded("Tent @gear @wet", "Read @quiet");
    ws.run(
      new TaskActions(ws.context()).update(ws.task("Tent"), {
        labels: ["GEAR", "wet"],
      }),
    );
    ws.run(
      new LabelActions(ws.context()).rename(Labels.label(ws, "gear"), "Kit"),
    );
    expect(ws.task("Tent").labels).toStrictEqual(["Kit", "wet"]);
    expect(ws.task("Read").labels).toStrictEqual(["quiet"]);
    expect(Labels.label(ws, "Kit").name).toBe("Kit");
  });

  it("refuses the name of another label", () => {
    const ws = Labels.seeded("Tent @gear", "Rope @kit");
    expect(() =>
      ws.run(
        new LabelActions(ws.context()).rename(Labels.label(ws, "gear"), "Kit"),
      ),
    ).toThrow("already exists");
  });
});

describe("deleteLabel", () => {
  it("takes the label off its tasks and leaves their other labels", () => {
    const ws = Labels.seeded("Tent @gear @wet", "Rope @gear");
    ws.run(new LabelActions(ws.context()).delete(Labels.label(ws, "gear")));
    expect(ws.task("Tent").labels).toStrictEqual(["wet"]);
    expect(ws.task("Rope").labels).toStrictEqual([]);
    expect(Lookup.live(ws.state.label).map(({ name }) => name)).toStrictEqual([
      "wet",
    ]);
  });

  it("deletes a label no task has", () => {
    const ws = Labels.seeded();
    ws.run(new LabelNames(ws.context()).add("spare"));
    expect(
      new LabelActions(ws.context()).delete(Labels.label(ws, "spare")),
    ).toHaveLength(1);
  });
});

describe("tasksLabeled", () => {
  it("tells a team's label from the user's own with the same name", () => {
    const ws = Labels.seeded("Tent @gear #Trip", "Rope @gear");
    const own = Labels.label(ws, "gear");
    const shared = Labels.inTeam(ws, "Trip", "gear");
    expect(
      new LabelUses(ws.state).tasksLabeled(own).map(({ title }) => title),
    ).toStrictEqual(["Rope"]);
    expect(
      new LabelUses(ws.state).tasksLabeled(shared).map(({ title }) => title),
    ).toStrictEqual(["Tent"]);
  });

  it("finds a team's label on other tasks only when no other team has it", () => {
    const ws = Labels.seeded("Tent @gear #Trip", "Rope @gear");
    const shared = Labels.inTeam(ws, "Trip", "gear");
    ws.run(
      new EntityActions(ws.context()).trash(
        "label",
        Labels.label(ws, "gear").id,
      ),
    );
    const titles = (): string[] =>
      new LabelUses(ws.state).tasksLabeled(shared).map(({ title }) => title);
    expect(titles()).toStrictEqual(["Tent", "Rope"]);
    const entity = { ...shared, id: "other-label", teamId: "club" };
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "label",
      id: entity.id,
      entity,
    });
    expect(titles()).toStrictEqual(["Tent"]);
  });
});
