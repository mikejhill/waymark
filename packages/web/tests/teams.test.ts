/** @file Tests for teams: what they hold, where projects can go, and the view of a team. */

import type { Label, Member, Project, Role } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  addFolder,
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  addTeam,
  EntityActions,
  completedFor,
  contentsOfTeam,
  hashOf,
  ReadingContexts,
  moveProject,
  offerToTeam,
  placeOf,
  placesFor,
  resolveView,
  teamsOf,
  toggleFold,
  viewKey,
  viewOf,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** The project with a name. */
function projectNamed(ws: Workspace, name: string): Project {
  const found = ws.state.project.get(ws.projectId(name));
  if (found === undefined) {
    throw new Error(`No project named ${name}`);
  }
  return found;
}

/** The only label. */
function onlyLabel(ws: Workspace): Label {
  const [found] = ws.state.label.values();
  if (found === undefined) {
    throw new Error("No label");
  }
  return found;
}

/** The user's only team and its only folder. */
function ids(ws: Workspace): { teamId: string; folderId: string } {
  return {
    teamId: teamsOf(ws.state)[0]?.id ?? "",
    folderId: [...ws.state.folder.keys()][0] ?? "",
  };
}

/** A workspace with a team, a folder in it, a project in each, and a personal project with a sub-project. */
function crew(): Workspace {
  const ws = new Workspace();
  ws.run(addTeam(ws.context(), "Crew"));
  const { teamId } = ids(ws);
  ws.run(addFolder(ws.context(), teamId, "Shelf"));
  ws.run(new ProjectActions(ws.context()).add("Maps", null, teamId));
  ws.run(new ProjectActions(ws.context()).add("Signs", null, teamId));
  ws.run(
    moveProject(ws.context(), projectNamed(ws, "Signs"), {
      teamId,
      folderId: ids(ws).folderId,
    }),
  );
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  ws.run(new ProjectActions(ws.context()).add("Garden", ws.projectId("Home")));
  return ws;
}

/** Give the user a role in a team that Bo is also in. */
function joinAs(ws: Workspace, role: Role): void {
  ws.state = { ...ws.state, userId: "me" };
  const { teamId } = ids(ws);
  for (const [userId, name, held] of [
    ["me", "Me", role],
    ["bo", "Bo", role === "owner" ? "editor" : "owner"],
  ] as const) {
    const at = ws.now.toISOString();
    const entity: Member = {
      id: `m-${userId}`,
      projectId: teamId,
      userId,
      name,
      role: held,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "member",
      id: entity.id,
      entity,
    });
  }
}

describe("what a team holds", () => {
  it("is its projects, on shelves or loose, with its labels and views", () => {
    const ws = crew();
    const { teamId } = ids(ws);
    ws.run(new LabelNames(ws.context()).add("urgent"));
    ws.run(new EntityActions(ws.context()).addView("Soon", "p1"));
    const viewId = [...ws.state.view.keys()][0] ?? "";
    ws.run(offerToTeam(ws.context(), "label", onlyLabel(ws).id, teamId));
    ws.run(offerToTeam(ws.context(), "view", viewId, teamId));
    const { loose, shelves, labels, views } = contentsOfTeam(ws.state, teamId);
    expect(loose.map(({ name }) => name)).toStrictEqual(["Maps"]);
    expect(
      shelves.map((s) => s.projects.map(({ name }) => name)),
    ).toStrictEqual([["Signs"]]);
    expect(labels.map(({ name }) => name)).toStrictEqual(["urgent"]);
    expect(views.map(({ name }) => name)).toStrictEqual(["Soon"]);
  });

  it("shows the projects of a trashed folder as loose", () => {
    const ws = crew();
    const { teamId, folderId } = ids(ws);
    ws.run(new EntityActions(ws.context()).trash("folder", folderId));
    const { loose, shelves } = contentsOfTeam(ws.state, teamId);
    expect(loose.map(({ name }) => name)).toStrictEqual(["Maps", "Signs"]);
    expect(shelves).toStrictEqual([]);
    expect(placeOf(ws.state, projectNamed(ws, "Signs"))).toBe(teamId);
  });

  it("folds and unfolds", () => {
    const ws = crew();
    const { teamId } = ids(ws);
    ws.run(toggleFold(ws.context(), "team", teamId));
    expect(ws.state.team.get(teamId)?.collapsed).toBe(true);
    ws.run(toggleFold(ws.context(), "team", teamId));
    expect(ws.state.team.get(teamId)?.collapsed).toBe(false);
  });
});

describe("moving a project", () => {
  it("into a team leaves its sub-projects where it was", () => {
    const ws = crew();
    const { teamId } = ids(ws);
    ws.run(
      moveProject(ws.context(), projectNamed(ws, "Home"), {
        teamId,
        folderId: null,
      }),
    );
    expect(projectNamed(ws, "Home").teamId).toBe(teamId);
    expect(projectNamed(ws, "Garden")).toMatchObject({ parentId: null });
    expect(
      contentsOfTeam(ws.state, teamId).loose.map(({ name }) => name),
    ).toStrictEqual(["Maps", "Home"]);
  });

  it.each<[Role, string, string[]]>([
    ["owner", "Maps", ["No Team", "Crew", "Crew / Shelf"]],
    ["editor", "Maps", ["Crew", "Crew / Shelf"]],
    ["editor", "Home", ["No Team", "Crew", "Crew / Shelf"]],
    ["viewer", "Home", ["No Team"]],
  ])("offers a team's %s places for %s", (role, name, labels) => {
    const ws = crew();
    joinAs(ws, role);
    const places = placesFor(ws.state, projectNamed(ws, name));
    expect(places.map(({ label }) => label)).toStrictEqual(labels);
  });
});

describe("the team view", () => {
  it("groups open tasks by project", () => {
    const ws = crew();
    const { teamId } = ids(ws);
    for (const line of ["Draw #Maps", "Paint #Signs", "Rest #Home"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    const ref = { kind: "team", id: teamId } as const;
    const view = resolveView(ws.state, ref, ws.now);
    expect(view).toMatchObject({
      title: "Crew",
      query: "team: Crew",
      count: 2,
    });
    expect(
      view.groups.map(({ title, nodes }) => [title, nodes[0]?.task.title]),
    ).toStrictEqual([
      ["Maps", "Draw"],
      ["Signs", "Paint"],
    ]);
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Draw")));
    expect(
      completedFor(ws.state, ref, ws.now).map(({ title }) => title),
    ).toStrictEqual(["Draw"]);
  });

  it("has a query that finds the same tasks", () => {
    const ws = crew();
    for (const line of ["Draw #Maps", "Rest #Home"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    const ref = { kind: "query", query: 'team: "cr*"' } as const;
    const { groups } = resolveView(ws.state, ref, ws.now);
    expect(groups[0]?.nodes.map(({ task }) => task.title)).toStrictEqual([
      "Draw",
    ]);
  });

  it("has an address and its own display options", () => {
    const ws = crew();
    const ref = { kind: "team", id: ids(ws).teamId } as const;
    expect(viewOf(hashOf(ref))).toStrictEqual(ref);
    expect(viewKey(ws.state, ref)).toBe(`team/${ref.id}`);
    expect(
      resolveView(ws.state, { kind: "team", id: "gone" }, ws.now).title,
    ).toBe("Missing Team");
  });
});

describe("people in a team", () => {
  it("can be named in a task line for any of its projects", () => {
    const ws = crew();
    joinAs(ws, "owner");
    const people = new ReadingContexts(ws.state).forLine(ws.now).people;
    expect(people?.get("signs")).toStrictEqual(["Me", "Bo", "me"]);
    expect(people?.has("home")).toBe(false);
  });
});
