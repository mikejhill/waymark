/** @file Tests for the rules of teams: what they hold, where projects may go, and who may change what. */

import type { Folder, Member, Project, Role, Template } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  AccessCheck,
  Commands,
  Access,
  WorkspaceStates,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T0, T1 } from "./fixtures.ts";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

const SHELF: Folder = {
  ...BASE,
  id: "shelf",
  teamId: "team1",
  name: "Shelf",
  order: "V",
  collapsed: false,
};

const TRIP: Template = {
  ...BASE,
  id: "trip",
  teamId: "team1",
  name: "Trip",
  order: "V",
  rows: [
    { kind: "section", name: "Before" },
    { kind: "task", depth: 0, line: "Pack tomorrow", description: "" },
  ],
};

/** A team with projects, and what its members try there. */
class Shelf {
  /** Update a project. */
  static change(id: string, changes: Partial<Project>): Command {
    const { name, teamId, folderId, parentId, order, archivedAt } = changes;
    return {
      id: Sample.nextId(),
      type: "update",
      at: T1,
      target: {
        kind: "project",
        id,
        changes: { name, teamId, folderId, parentId, order, archivedAt },
      },
    };
  }

  /** A workspace with a team holding a shelf and a project, and a personal project; `me` has the role. */
  static workspace(role: Role | null = null): WorkspaceState {
    let state = Sample.seeded();
    for (const command of [
      Sample.put({ kind: "team", value: Sample.team() }),
      Sample.put({ kind: "folder", value: SHELF }),
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "plan", name: "Plan", teamId: "team1" }),
      }),
      Sample.put({
        kind: "section",
        value: Sample.section({ id: "in-plan", projectId: "plan" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "dig", projectId: "plan" }),
      }),
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "mine", name: "Mine" }),
      }),
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "shared", name: "shared", teamId: "team1" }),
      }),
      Sample.put({ kind: "template", value: TRIP }),
    ]) {
      state = CommandRunner.applyTo(state, command).state;
    }
    if (role === null) {
      return state;
    }
    for (const [userId, held] of [
      ["me", role],
      ["bo", role === "owner" ? "editor" : "owner"],
    ] as const) {
      const entity: Member = {
        ...BASE,
        id: `m-${userId}`,
        projectId: "team1",
        userId,
        name: userId,
        role: held,
      };
      state = WorkspaceStates.withChange(state, {
        kind: "member",
        id: entity.id,
        entity,
      });
    }
    return state;
  }

  /** The roles that allow a command. */
  static allowedFor(command: Command): Role[] {
    return (["owner", "editor", "commenter", "viewer"] as const).filter(
      (role) => {
        const before = Shelf.workspace(role);
        const { state, changes } = CommandRunner.applyTo(before, command);
        try {
          new AccessCheck(before, "me").check(state, changes);
          return true;
        } catch {
          return false;
        }
      },
    );
  }
}

describe("templates", () => {
  it("can be changed by those who may edit the team", () => {
    expect(
      Shelf.allowedFor({
        id: Sample.nextId(),
        type: "update",
        at: T1,
        target: { kind: "template", id: "trip", changes: { name: "Journey" } },
      }),
    ).toStrictEqual(["owner", "editor"]);
  });

  it("go to the trash with their team, and come back with it", () => {
    const command = { at: T1, kind: "team", entityId: "team1" } as const;
    const { state } = CommandRunner.applyTo(Shelf.workspace(), {
      ...command,
      id: Sample.nextId(),
      type: "delete",
    });
    expect(state.template.get("trip")?.deletedAt).toBe(T1);
    const back = CommandRunner.applyTo(state, {
      ...command,
      id: Sample.nextId(),
      type: "restore",
    });
    expect(back.state.template.get("trip")?.deletedAt).toBeNull();
  });

  it("cannot be offered to a team that does not exist", () => {
    expect(() =>
      CommandRunner.applyTo(
        Shelf.workspace(),
        Sample.put({
          kind: "template",
          value: { ...TRIP, id: "t2", teamId: "no" },
        }),
      ),
    ).toThrow("That team does not exist");
  });

  it("cannot be longer than a request may be", () => {
    const line = "x".repeat(4000);
    const rows = Array.from({ length: 101 }, () => ({
      kind: "task" as const,
      depth: 0,
      line,
      description: "",
    }));
    const decoded = Commands.decode(
      Sample.put({ kind: "template", value: { ...TRIP, rows } }),
    );
    expect(decoded).toMatchObject({ ok: false });
  });
});

describe("what belongs to a team", () => {
  it("is everything in its projects, and what names it", () => {
    const state = Shelf.workspace();
    expect(new Access(state).spaceOf("team", "team1")).toBe("team1");
    expect(new Access(state).spaceOf("folder", "shelf")).toBe("team1");
    expect(new Access(state).spaceOf("label", "shared")).toBe("team1");
    expect(new Access(state).spaceOf("template", "trip")).toBe("team1");
    expect(new Access(state).spaceOf("project", "plan")).toBe("team1");
    expect(new Access(state).spaceOf("task", "dig")).toBe("team1");
    expect(new Access(state).spaceOf("project", "mine")).toBe("mine");
    expect(new Access(state).spaceOf("team", "other")).toBeNull();
    expect(new Access(state).spaceOf("setting", "homeView")).toBeNull();
  });
});

describe("projects in a team", () => {
  it.each<[string, Command, string]>([
    [
      "a team that does not exist",
      Shelf.change("mine", { teamId: "other" }),
      "That team does not exist",
    ],
    [
      "a folder without its team",
      Shelf.change("mine", { folderId: "shelf" }),
      "in a folder of another team",
    ],
    [
      "inside another project",
      Shelf.change("plan", { parentId: "mine" }),
      "Projects in a team go in folders",
    ],
    [
      "a personal project inside one of the team's",
      Shelf.change("mine", { parentId: "plan" }),
      "Projects in a team go in folders",
    ],
    [
      "the Inbox",
      Shelf.change("inbox", { teamId: "team1" }),
      "The Inbox cannot be in a team",
    ],
  ])("cannot be in %s", (_name, command, message) => {
    expect(() => CommandRunner.applyTo(Shelf.workspace(), command)).toThrow(
      message,
    );
  });

  it("cannot hold sub-projects when they move in", () => {
    const { state } = CommandRunner.applyTo(
      Shelf.workspace(),
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "sub", name: "Sub", parentId: "mine" }),
      }),
    );
    expect(() =>
      CommandRunner.applyTo(state, Shelf.change("mine", { teamId: "team1" })),
    ).toThrow("Projects in a team go in folders");
  });
});

describe("team roles", () => {
  const remove = (
    type: "delete" | "purge",
    kind: "team" | "project" | "folder",
    entityId: string,
  ): Command =>
    type === "purge"
      ? { id: Sample.nextId(), type, kind, entityId }
      : { id: Sample.nextId(), type, at: T1, kind, entityId };

  it.each<[string, Command, Role[]]>([
    [
      "add a project",
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "new", name: "New", teamId: "team1" }),
      }),
      ["owner", "editor"],
    ],
    [
      "move their own project in",
      Shelf.change("mine", { teamId: "team1" }),
      ["owner", "editor"],
    ],
    ["move a project out", Shelf.change("plan", { teamId: null }), ["owner"]],
    [
      "arrange projects",
      Shelf.change("plan", { order: "k", folderId: "shelf" }),
      ["owner", "editor"],
    ],
    [
      "archive a project",
      Shelf.change("plan", { archivedAt: T1 }),
      ["owner", "editor"],
    ],
    [
      "trash a project",
      remove("delete", "project", "plan"),
      ["owner", "editor"],
    ],
    [
      "delete a project for good",
      remove("purge", "project", "plan"),
      ["owner"],
    ],
    [
      "remove a folder",
      remove("purge", "folder", "shelf"),
      ["owner", "editor"],
    ],
    ["delete the team", remove("delete", "team", "team1"), ["owner"]],
    [
      "rename the team",
      Sample.put({ kind: "team", value: Sample.team({ name: "Us" }) }),
      ["owner", "editor"],
    ],
    [
      "place the team in their sidebar",
      Sample.put({
        kind: "team",
        value: Sample.team({ order: "k", collapsed: true }),
      }),
      ["owner", "editor", "commenter", "viewer"],
    ],
  ])("who may %s", (_name, command, roles) => {
    expect(Shelf.allowedFor(command)).toStrictEqual(roles);
  });
});
