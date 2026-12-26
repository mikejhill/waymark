/** @file Tests for teams: what they hold, where projects can go, and the view of a team. */

import type { Label, Member, Project, Role } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TeamActions,
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  CompletedTasks,
  Teams,
  Routes,
  ReadingContexts,
  ProjectPlaces,
  ViewResolver,
  Displays,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace with a team, and reads it. */
class Crew {
  /** The project with a name. */
  static projectNamed(ws: Workspace, name: string): Project {
    const found = ws.state.project.get(ws.projectId(name));
    if (found === undefined) {
      throw new Error(`No project named ${name}`);
    }
    return found;
  }

  /** The one label there is, whatever it is called. */
  static onlyLabel(ws: Workspace): Label {
    const [found] = ws.state.label.values();
    if (found === undefined) {
      throw new Error("No label");
    }
    return found;
  }

  /** The user's only team and its only folder. */
  static ids(ws: Workspace): { teamId: string; folderId: string } {
    return {
      teamId: new Teams(ws.state).all()[0]?.id ?? "",
      folderId: [...ws.state.folder.keys()][0] ?? "",
    };
  }

  /** A workspace with a team, a folder in it, a project in each, and a personal project with a sub-project. */
  static crew(): Workspace {
    const ws = new Workspace();
    ws.run(new TeamActions(ws.context()).addTeam("Crew"));
    const { teamId } = Crew.ids(ws);
    ws.run(new TeamActions(ws.context()).addFolder(teamId, "Shelf"));
    ws.run(new ProjectActions(ws.context()).add("Maps", null, teamId));
    ws.run(new ProjectActions(ws.context()).add("Signs", null, teamId));
    ws.run(
      new TeamActions(ws.context()).moveProject(
        Crew.projectNamed(ws, "Signs"),
        {
          teamId,
          folderId: Crew.ids(ws).folderId,
        },
      ),
    );
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new ProjectActions(ws.context()).add("Garden", ws.projectId("Home")),
    );
    return ws;
  }

  /** Give the user a role in a team that Bo is also in. */
  static joinAs(ws: Workspace, role: Role): void {
    ws.state = { ...ws.state, userId: "me" };
    const { teamId } = Crew.ids(ws);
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
}

describe("what a team holds", () => {
  it("is its projects, on shelves or loose, with its labels and views", () => {
    const ws = Crew.crew();
    const { teamId } = Crew.ids(ws);
    ws.run(new LabelNames(ws.context()).add("urgent"));
    ws.run(new EntityActions(ws.context()).addView("Soon", "p1"));
    const viewId = [...ws.state.view.keys()][0] ?? "";
    ws.run(
      new TeamActions(ws.context()).offerToTeam(
        "label",
        Crew.onlyLabel(ws).id,
        teamId,
      ),
    );
    ws.run(new TeamActions(ws.context()).offerToTeam("view", viewId, teamId));
    const { loose, shelves, labels, views } = new Teams(ws.state).contentsOf(
      teamId,
    );
    expect(loose.map(({ name }) => name)).toStrictEqual(["Maps"]);
    expect(
      shelves.map((s) => s.projects.map(({ name }) => name)),
    ).toStrictEqual([["Signs"]]);
    expect(labels.map(({ name }) => name)).toStrictEqual(["urgent"]);
    expect(views.map(({ name }) => name)).toStrictEqual(["Soon"]);
  });

  it("shows the projects of a trashed folder as loose", () => {
    const ws = Crew.crew();
    const { teamId, folderId } = Crew.ids(ws);
    ws.run(new EntityActions(ws.context()).trash("folder", folderId));
    const { loose, shelves } = new Teams(ws.state).contentsOf(teamId);
    expect(loose.map(({ name }) => name)).toStrictEqual(["Maps", "Signs"]);
    expect(shelves).toStrictEqual([]);
    expect(new ProjectPlaces(ws.state).of(Crew.projectNamed(ws, "Signs"))).toBe(
      teamId,
    );
  });

  it("folds and unfolds", () => {
    const ws = Crew.crew();
    const { teamId } = Crew.ids(ws);
    ws.run(new TeamActions(ws.context()).toggleFold("team", teamId));
    expect(ws.state.team.get(teamId)?.collapsed).toBe(true);
    ws.run(new TeamActions(ws.context()).toggleFold("team", teamId));
    expect(ws.state.team.get(teamId)?.collapsed).toBe(false);
  });
});

describe("moving a project", () => {
  it("into a team leaves its sub-projects where it was", () => {
    const ws = Crew.crew();
    const { teamId } = Crew.ids(ws);
    ws.run(
      new TeamActions(ws.context()).moveProject(Crew.projectNamed(ws, "Home"), {
        teamId,
        folderId: null,
      }),
    );
    expect(Crew.projectNamed(ws, "Home").teamId).toBe(teamId);
    expect(Crew.projectNamed(ws, "Garden")).toMatchObject({ parentId: null });
    expect(
      new Teams(ws.state).contentsOf(teamId).loose.map(({ name }) => name),
    ).toStrictEqual(["Maps", "Home"]);
  });

  it.each<[Role, string, string[]]>([
    ["owner", "Maps", ["No Team", "Crew", "Crew / Shelf"]],
    ["editor", "Maps", ["Crew", "Crew / Shelf"]],
    ["editor", "Home", ["No Team", "Crew", "Crew / Shelf"]],
    ["viewer", "Home", ["No Team"]],
  ])("offers a team's %s places for %s", (role, name, labels) => {
    const ws = Crew.crew();
    Crew.joinAs(ws, role);
    const places = new ProjectPlaces(ws.state).choicesFor(
      Crew.projectNamed(ws, name),
    );
    expect(places.map(({ label }) => label)).toStrictEqual(labels);
  });
});

describe("the team view", () => {
  it("groups open tasks by project", () => {
    const ws = Crew.crew();
    const { teamId } = Crew.ids(ws);
    for (const line of ["Draw #Maps", "Paint #Signs", "Rest #Home"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    const ref = { kind: "team", id: teamId } as const;
    const view = new ViewResolver(ws.state).resolve(ref, ws.now);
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
      new CompletedTasks(ws.state).of(ref, ws.now).map(({ title }) => title),
    ).toStrictEqual(["Draw"]);
  });

  it("has a query that finds the same tasks", () => {
    const ws = Crew.crew();
    for (const line of ["Draw #Maps", "Rest #Home"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    const ref = { kind: "query", query: 'team: "cr*"' } as const;
    const { groups } = new ViewResolver(ws.state).resolve(ref, ws.now);
    expect(groups[0]?.nodes.map(({ task }) => task.title)).toStrictEqual([
      "Draw",
    ]);
  });

  it("has an address and its own display options", () => {
    const ws = Crew.crew();
    const ref = { kind: "team", id: Crew.ids(ws).teamId } as const;
    expect(Routes.viewOf(Routes.hashOf(ref))).toStrictEqual(ref);
    expect(new Displays(ws.state).keyOf(ref)).toBe(`team/${ref.id}`);
    expect(
      new ViewResolver(ws.state).resolve({ kind: "team", id: "gone" }, ws.now)
        .title,
    ).toBe("Missing Team");
  });
});

describe("people in a team", () => {
  it("can be named in a task line for any of its projects", () => {
    const ws = Crew.crew();
    Crew.joinAs(ws, "owner");
    const people = new ReadingContexts(ws.state).forLine(ws.now).people;
    expect(people?.get("signs")).toStrictEqual(["Me", "Bo", "me"]);
    expect(people?.has("home")).toBe(false);
  });
});
