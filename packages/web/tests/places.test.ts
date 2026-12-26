/** @file Tests for favorites, archiving, duplicating, and the home view. */

import { describe, expect, it } from "vitest";

import {
  addLabel,
  addProject,
  addTask,
  addView,
  archivedProjects,
  duplicateTask,
  favoritesOf,
  homeView,
  resolveView,
  setArchived,
  setHomeView,
  toggleComplete,
  toggleFavorite,
  trash,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** Ids of the first project, label, and view named. */
function ids(ws: Workspace): { project: string; label: string; view: string } {
  return {
    project: ws.projectId("Home"),
    label: [...ws.state.label.values()][0]?.id ?? "",
    view: [...ws.state.view.values()][0]?.id ?? "",
  };
}

describe("favorites", () => {
  it("lists favorite projects, labels, and views, and toggles back", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addLabel(ws.context(), "calls"));
    ws.run(addView(ws.context(), "Urgent", "p1"));
    const { project, label, view } = ids(ws);
    expect(favoritesOf(ws.state)).toStrictEqual([]);
    ws.run(toggleFavorite(ws.context(), "view", view));
    ws.run(toggleFavorite(ws.context(), "label", label));
    ws.run(toggleFavorite(ws.context(), "project", project));
    expect(favoritesOf(ws.state).map((place) => place.label)).toStrictEqual([
      "Home",
      "@calls",
      "Urgent",
    ]);
    ws.run(toggleFavorite(ws.context(), "project", project));
    expect(favoritesOf(ws.state).map((place) => place.label)).toStrictEqual([
      "@calls",
      "Urgent",
    ]);
  });

  it("leaves out deleted favorites", () => {
    const ws = new Workspace();
    ws.run(addLabel(ws.context(), "calls"));
    const { label } = ids(ws);
    ws.run(toggleFavorite(ws.context(), "label", label));
    ws.run(trash(ws.context(), "label", label));
    expect(favoritesOf(ws.state)).toStrictEqual([]);
  });
});

describe("archiving", () => {
  it("hides an archived project's tasks and brings them back", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(
      addTask(ws.context(), ws.draft("Fix gate today #Home"), NO_DEFAULTS),
    );
    const project = ws.projectId("Home");
    ws.run(toggleFavorite(ws.context(), "project", project));
    ws.run(setArchived(ws.context(), project, true));
    const today = (): number =>
      resolveView(ws.state, { kind: "builtin", id: "today" }, ws.now).count;
    expect(today()).toBe(0);
    expect(archivedProjects(ws.state).map((p) => p.name)).toStrictEqual([
      "Home",
    ]);
    expect(favoritesOf(ws.state)).toStrictEqual([]);
    ws.run(setArchived(ws.context(), project, false));
    expect(today()).toBe(1);
    expect(archivedProjects(ws.state)).toStrictEqual([]);
  });

  it("lists the most recently archived project first", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(addProject(ws.context(), "Work", null));
    ws.run(setArchived(ws.context(), ws.projectId("Home"), true));
    const later = { ...ws.context(), now: new Date(ws.now.getTime() + 60_000) };
    ws.run(setArchived(later, ws.projectId("Work"), true));
    expect(archivedProjects(ws.state).map((p) => p.name)).toStrictEqual([
      "Work",
      "Home",
    ]);
  });
});

describe("duplicateTask", () => {
  it("copies a task and its open sub-tasks right below it, reopened", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Pack bags"), NO_DEFAULTS));
    ws.run(addTask(ws.context(), ws.draft("Call taxi"), NO_DEFAULTS));
    const parent = ws.task("Pack bags");
    ws.run(
      addTask(ws.context(), ws.draft("Socks"), NO_DEFAULTS, {
        parentId: parent.id,
      }),
    );
    ws.run(toggleComplete(ws.context(), ws.task("Pack bags")));
    ws.run(duplicateTask(ws.context(), ws.task("Pack bags")));
    const inbox = resolveView(
      ws.state,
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
    expect(homeView(ws.state)).toBe("#/today");
    ws.run(setHomeView(ws.context(), "#/upcoming"));
    ws.run(setHomeView(ws.context(), "#/inbox"));
    expect(homeView(ws.state)).toBe("#/inbox");
  });
});
