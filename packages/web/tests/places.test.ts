/** @file Tests for favorites, archiving, duplicating, and the home view. */

import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  Places,
  Preferences,
  ViewResolver,
  SettingActions,
} from "../src/workspace/index.ts";
import { Workspace, Workspaces } from "./workspace-fixtures.ts";

/** Reads the ids of what a workspace has. */
class Ids {
  /** Ids of the first project, label, and view named. */
  static ids(ws: Workspace): { project: string; label: string; view: string } {
    return {
      project: ws.projectId("Home"),
      label: [...ws.state.label.values()][0]?.id ?? "",
      view: [...ws.state.view.values()][0]?.id ?? "",
    };
  }
}

describe("favorites", () => {
  it("lists favorite projects, labels, and views, and toggles back", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(new LabelNames(ws.context()).add("calls"));
    ws.run(new EntityActions(ws.context()).addView("Urgent", "p1"));
    const { project, label, view } = Ids.ids(ws);
    expect(new Places(ws.state).favorites()).toStrictEqual([]);
    ws.run(new EntityActions(ws.context()).toggleFavorite("view", view));
    ws.run(new EntityActions(ws.context()).toggleFavorite("label", label));
    ws.run(new EntityActions(ws.context()).toggleFavorite("project", project));
    expect(
      new Places(ws.state).favorites().map((place) => place.label),
    ).toStrictEqual(["Home", "@calls", "Urgent"]);
    ws.run(new EntityActions(ws.context()).toggleFavorite("project", project));
    expect(
      new Places(ws.state).favorites().map((place) => place.label),
    ).toStrictEqual(["@calls", "Urgent"]);
  });

  it("leaves out deleted favorites", () => {
    const ws = new Workspace();
    ws.run(new LabelNames(ws.context()).add("calls"));
    const { label } = Ids.ids(ws);
    ws.run(new EntityActions(ws.context()).toggleFavorite("label", label));
    ws.run(new EntityActions(ws.context()).trash("label", label));
    expect(new Places(ws.state).favorites()).toStrictEqual([]);
  });
});

describe("archiving", () => {
  it("hides an archived project's tasks and brings them back", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Fix gate today #Home"),
        Workspaces.noDefaults,
      ),
    );
    const project = ws.projectId("Home");
    ws.run(new EntityActions(ws.context()).toggleFavorite("project", project));
    ws.run(new ProjectActions(ws.context()).setArchived(project, true));
    const today = (): number =>
      new ViewResolver(ws.state).resolve(
        { kind: "builtin", id: "today" },
        ws.now,
      ).count;
    expect(today()).toBe(0);
    expect(new Places(ws.state).archived().map((p) => p.name)).toStrictEqual([
      "Home",
    ]);
    expect(new Places(ws.state).favorites()).toStrictEqual([]);
    ws.run(new ProjectActions(ws.context()).setArchived(project, false));
    expect(today()).toBe(1);
    expect(new Places(ws.state).archived()).toStrictEqual([]);
  });

  it("lists the most recently archived project first", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(new ProjectActions(ws.context()).add("Work", null));
    ws.run(
      new ProjectActions(ws.context()).setArchived(ws.projectId("Home"), true),
    );
    const later = { ...ws.context(), now: new Date(ws.now.getTime() + 60_000) };
    ws.run(new ProjectActions(later).setArchived(ws.projectId("Work"), true));
    expect(new Places(ws.state).archived().map((p) => p.name)).toStrictEqual([
      "Work",
      "Home",
    ]);
  });
});

describe("duplicateTask", () => {
  it("copies a task and its open sub-tasks right below it, reopened", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Pack bags"),
        Workspaces.noDefaults,
      ),
    );
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Call taxi"),
        Workspaces.noDefaults,
      ),
    );
    const parent = ws.task("Pack bags");
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Socks"),
        Workspaces.noDefaults,
        {
          parentId: parent.id,
        },
      ),
    );
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Pack bags")));
    ws.run(new TaskActions(ws.context()).duplicate(ws.task("Pack bags")));
    const inbox = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "inbox" },
      ws.now,
    );
    expect(
      inbox.groups.flatMap((group) =>
        group.nodes.map((node) => [node.task.title, node.depth]),
      ),
    ).toStrictEqual([
      ["Pack bags", 0],
      ["Socks", 1],
      ["Call taxi", 0],
    ]);
  });
});

describe("home view", () => {
  it("opens Today until another view is chosen", () => {
    const ws = new Workspace();
    expect(new Preferences(ws.state).homeView()).toBe("#/today");
    ws.run(new SettingActions(ws.context()).setHomeView("#/upcoming"));
    ws.run(new SettingActions(ws.context()).setHomeView("#/inbox"));
    expect(new Preferences(ws.state).homeView()).toBe("#/inbox");
  });
});
