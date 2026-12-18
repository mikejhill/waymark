/** @file Tests for the rules of teams: what they hold, where projects may go, and who may change what. */

import type { Folder, Member, Project, Role } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  checkAccess,
  spaceOf,
  withChange,
  type Command,
  type WorkspaceState,
} from "../src/index.js";
import {
  label,
  nextId,
  project,
  put,
  seeded,
  section,
  T0,
  T1,
  task,
  team,
} from "./fixtures.js";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

const SHELF: Folder = {
  ...BASE,
  id: "shelf",
  teamId: "team1",
  name: "Shelf",
  order: "V",
  collapsed: false,
};

/** Update a project. */
function change(id: string, changes: Partial<Project>): Command {
  const { name, teamId, folderId, parentId, order, archivedAt } = changes;
  return {
    id: nextId(),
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
function workspace(role: Role | null = null): WorkspaceState {
  let state = seeded();
  for (const command of [
    put({ kind: "team", value: team() }),
    put({ kind: "folder", value: SHELF }),
    put({
      kind: "project",
      value: project({ id: "plan", name: "Plan", teamId: "team1" }),
    }),
    put({
      kind: "section",
      value: section({ id: "in-plan", projectId: "plan" }),
    }),
    put({ kind: "task", value: task({ id: "dig", projectId: "plan" }) }),
    put({ kind: "project", value: project({ id: "mine", name: "Mine" }) }),
    put({
      kind: "label",
      value: label({ id: "shared", name: "shared", teamId: "team1" }),
    }),
  ]) {
    state = applyCommand(state, command).state;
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
    state = withChange(state, { kind: "member", id: entity.id, entity });
  }
  return state;
}

/** The roles that allow a command. */
function allowedFor(command: Command): Role[] {
  return (["owner", "editor", "commenter", "viewer"] as const).filter(
    (role) => {
      const before = workspace(role);
      const { state, changes } = applyCommand(before, command);
      try {
        checkAccess(before, state, changes, "me");
        return true;
      } catch {
        return false;
      }
    },
  );
}

describe("what belongs to a team", () => {
  it("is everything in its projects, and what names it", () => {
    const state = workspace();
    expect(spaceOf(state, "team", "team1")).toBe("team1");
    expect(spaceOf(state, "folder", "shelf")).toBe("team1");
    expect(spaceOf(state, "label", "shared")).toBe("team1");
    expect(spaceOf(state, "project", "plan")).toBe("team1");
    expect(spaceOf(state, "task", "dig")).toBe("team1");
    expect(spaceOf(state, "project", "mine")).toBe("mine");
    expect(spaceOf(state, "team", "other")).toBeNull();
    expect(spaceOf(state, "setting", "homeView")).toBeNull();
  });
});

describe("projects in a team", () => {
  it.each<[string, Command, string]>([
    [
      "a team that does not exist",
      change("mine", { teamId: "other" }),
      "That team does not exist",
    ],
    [
      "a folder without its team",
      change("mine", { folderId: "shelf" }),
      "in a folder of another team",
    ],
    [
      "inside another project",
      change("plan", { parentId: "mine" }),
      "Projects in a team go in folders",
    ],
    [
      "a personal project inside one of the team's",
      change("mine", { parentId: "plan" }),
      "Projects in a team go in folders",
    ],
    [
      "the Inbox",
      change("inbox", { teamId: "team1" }),
      "The Inbox cannot be in a team",
    ],
  ])("cannot be in %s", (_name, command, message) => {
    expect(() => applyCommand(workspace(), command)).toThrow(message);
  });

  it("cannot hold sub-projects when they move in", () => {
    const { state } = applyCommand(
      workspace(),
      put({
        kind: "project",
        value: project({ id: "sub", name: "Sub", parentId: "mine" }),
      }),
    );
    expect(() =>
      applyCommand(state, change("mine", { teamId: "team1" })),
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
      ? { id: nextId(), type, kind, entityId }
      : { id: nextId(), type, at: T1, kind, entityId };

  it.each<[string, Command, Role[]]>([
    [
      "add a project",
      put({
        kind: "project",
        value: project({ id: "new", name: "New", teamId: "team1" }),
      }),
      ["owner", "editor"],
    ],
    [
      "move their own project in",
      change("mine", { teamId: "team1" }),
      ["owner", "editor"],
    ],
    ["move a project out", change("plan", { teamId: null }), ["owner"]],
    [
      "arrange projects",
      change("plan", { order: "k", folderId: "shelf" }),
      ["owner", "editor"],
    ],
    [
      "archive a project",
      change("plan", { archivedAt: T1 }),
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
      put({ kind: "team", value: team({ name: "Us" }) }),
      ["owner", "editor"],
    ],
    [
      "place the team in their sidebar",
      put({ kind: "team", value: team({ order: "k", collapsed: true }) }),
      ["owner", "editor", "commenter", "viewer"],
    ],
  ])("who may %s", (_name, command, roles) => {
    expect(allowedFor(command)).toEqual(roles);
  });
});
