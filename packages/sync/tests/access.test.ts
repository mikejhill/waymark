/** @file Tests for what each role may change in a shared project. */

import type { Comment, Member, Project, Role } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  checkAccess,
  membersOf,
  withAuthor,
  withChange,
  type Command,
  type PutTarget,
  type WorkspaceState,
} from "../src/index.js";

import { T0, T1, nextId, project, put, seeded, task } from "./fixtures.js";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

/** Store an entity of a kind. */
function putAs<K extends "project" | "task" | "comment">(
  kind: K,
  value: Extract<PutTarget, { kind: K }>["value"],
): Command {
  return put({ kind, value } as PutTarget);
}

/** A comment on the shared task. */
function comment(authorId: string | undefined, id = "c1"): Comment {
  return {
    ...BASE,
    id,
    taskId: "shared",
    projectId: null,
    body: "Hello",
    attachments: [],
    authorId,
  };
}

/** Store a member. */
function withMember(
  state: WorkspaceState,
  userId: string,
  role: Role,
): WorkspaceState {
  const entity: Member = {
    ...BASE,
    id: `m-${userId}`,
    projectId: "team",
    userId,
    name: userId,
    role,
  };
  return withChange(state, { kind: "member", id: entity.id, entity });
}

/** A workspace with a project shared between Ana, its owner, and `me`. */
function shared(role: Role): WorkspaceState {
  let state = seeded();
  for (const command of [
    putAs("project", project({ id: "team", name: "Team" })),
    putAs("project", project({ id: "mine", name: "Mine" })),
    putAs("task", task({ id: "shared", projectId: "team" })),
    putAs("task", task({ id: "own", projectId: "mine" })),
    putAs("comment", comment("ana", "by-ana")),
    putAs("comment", comment("me", "by-me")),
    putAs("comment", comment(undefined, "by-nobody")),
  ]) {
    state = applyCommand(state, command).state;
  }
  return role === "owner"
    ? withMember(state, "me", role)
    : withMember(withMember(state, "ana", "owner"), "me", role);
}

/** Whether a role allows a command. */
function allows(role: Role, command: Command): boolean {
  const before = shared(role);
  const signed = withAuthor(before, command, "me");
  const { state, changes } = applyCommand(before, signed);
  try {
    checkAccess(before, state, changes, "me");
    return true;
  } catch {
    return false;
  }
}

/** The roles that allow a command. */
function allowedFor(command: Command): Role[] {
  const roles = ["owner", "editor", "commenter", "viewer"] as const;
  return roles.filter((role) => allows(role, command));
}

/** Update the shared project. */
function updateProject(changes: Partial<Project>): Command {
  return {
    id: nextId(),
    type: "update",
    at: T1,
    target: { kind: "project", id: "team", changes },
  };
}

/** Move a task to a project. */
function move(id: string, projectId: string): Command {
  return {
    id: nextId(),
    type: "update",
    at: T1,
    target: { kind: "task", id, changes: { projectId } },
  };
}

/** Delete an entity. */
function remove(
  kind: "project" | "task" | "comment",
  entityId: string,
): Command {
  return { id: nextId(), type: "delete", at: T1, kind, entityId };
}

describe("roles", () => {
  it.each<[string, Command, Role[]]>([
    [
      "add a task",
      putAs("task", task({ id: "new", projectId: "team" })),
      ["owner", "editor"],
    ],
    [
      "complete a task",
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "shared",
        today: "2026-12-17",
      },
      ["owner", "editor"],
    ],
    ["move a task out", move("shared", "mine"), ["owner", "editor"]],
    ["move a task in", move("own", "team"), ["owner", "editor"]],
    ["rename the project", updateProject({ name: "Us" }), ["owner", "editor"]],
    ["archive the project", updateProject({ archivedAt: T1 }), ["owner"]],
    ["delete the project", remove("project", "team"), ["owner"]],
    [
      "delete a task with comments by others",
      remove("task", "shared"),
      ["owner", "editor"],
    ],
    [
      "comment",
      putAs("comment", comment(undefined, "new")),
      ["owner", "editor", "commenter"],
    ],
    [
      "delete their own comment",
      remove("comment", "by-me"),
      ["owner", "editor", "commenter"],
    ],
    ["delete someone else's comment", remove("comment", "by-ana"), ["owner"]],
    [
      "edit someone else's comment",
      putAs("comment", { ...comment("me", "by-ana"), body: "Changed" }),
      [],
    ],
    [
      "edit a comment from before sharing",
      putAs("comment", { ...comment("me", "by-nobody"), body: "Changed" }),
      ["owner"],
    ],
    [
      "place the project in their own sidebar",
      updateProject({ favorite: true, collapsed: true, parentId: "mine" }),
      ["owner", "editor", "commenter", "viewer"],
    ],
    [
      "change their own project",
      remove("project", "mine"),
      ["owner", "editor", "commenter", "viewer"],
    ],
  ])("who may %s", (_name, command, roles) => {
    expect(allowedFor(command)).toEqual(roles);
  });

  it("lists members with the owner first", () => {
    const state = withMember(shared("viewer"), "bo", "editor");
    expect(membersOf(state, "team").map(({ userId }) => userId)).toEqual([
      "ana",
      "bo",
      "me",
    ]);
  });
});

describe("comment authors", () => {
  it("are recorded for a new comment and never change", () => {
    const state = shared("editor");
    const author = (value: Comment): string | undefined => {
      const command = withAuthor(state, putAs("comment", value), "me");
      return applyCommand(state, command).state.comment.get(value.id)?.authorId;
    };
    expect(author(comment("ana", "forged"))).toBe("me");
    expect(author(comment("me", "by-ana"))).toBe("ana");
    expect(author(comment("me", "by-nobody"))).toBeUndefined();
  });
});

describe("purging a shared project", () => {
  it("removes its members too", () => {
    const { state } = applyCommand(shared("owner"), {
      id: nextId(),
      type: "purge",
      kind: "project",
      entityId: "team",
    });
    expect(state.member.size).toBe(0);
  });
});
