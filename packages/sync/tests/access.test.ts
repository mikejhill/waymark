/** @file Tests for what each role may change in a shared project. */

import type { Comment, Member, Project, Role } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  checkAccess,
  membersOf,
  planFor,
  signCommand,
  withChange,
  type Command,
  type PutTarget,
  type WorkspaceState,
} from "../src/index.ts";
import { T0, T1, nextId, project, put, seeded, task } from "./fixtures.ts";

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
  const signed = signCommand(before, command, "me");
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

/** React to a comment, claiming to be someone else. */
function react(commentId: string, on = true): Command {
  return {
    id: nextId(),
    type: "react",
    commentId,
    userId: "ana",
    emoji: "👍",
    on,
  };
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
      "react to someone else's comment",
      react("by-ana"),
      ["owner", "editor", "commenter"],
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
    expect(allowedFor(command)).toStrictEqual(roles);
  });

  it("lists members with the owner first", () => {
    const state = withMember(shared("viewer"), "bo", "editor");
    expect(membersOf(state, "team").map(({ userId }) => userId)).toStrictEqual([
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
      const command = signCommand(state, putAs("comment", value), "me");
      return applyCommand(state, command).state.comment.get(value.id)?.authorId;
    };
    expect(author(comment("ana", "forged"))).toBe("me");
    expect(author(comment("me", "by-ana"))).toBe("ana");
    expect(author(comment("me", "by-nobody"))).toBeUndefined();
  });
});

describe("reactions", () => {
  const apply = (state: WorkspaceState, command: Command): WorkspaceState =>
    applyCommand(state, signCommand(state, command, "me")).state;
  const reactions = (state: WorkspaceState): unknown =>
    state.comment.get("by-me")?.reactions;

  it("belong to whoever sends them, once each, and can be taken back", () => {
    const once = apply(shared("commenter"), react("by-me"));
    expect(reactions(once)).toStrictEqual([{ emoji: "👍", userIds: ["me"] }]);
    expect(reactions(apply(once, react("by-me")))).toStrictEqual(
      reactions(once),
    );
    expect(reactions(apply(once, react("by-me", false)))).toStrictEqual([]);
  });

  it("stay when the comment is edited, and cannot be made up", () => {
    const once = apply(shared("commenter"), react("by-me"));
    const forged = {
      ...comment("me", "by-me"),
      body: "Changed",
      reactions: [{ emoji: "🎉" as const, userIds: ["ana"] }],
    };
    const edited = apply(once, putAs("comment", forged));
    expect(edited.comment.get("by-me")?.body).toBe("Changed");
    expect(reactions(edited)).toStrictEqual(reactions(once));
    const made = apply(once, putAs("comment", { ...forged, id: "new" }));
    expect(made.comment.get("new")?.reactions).toBeUndefined();
  });
});

describe("assignees", () => {
  const assignTo = (assigneeId: string): Command => ({
    id: nextId(),
    type: "update",
    at: T1,
    target: { kind: "task", id: "shared", changes: { assigneeId } },
  });

  it("remember who gave them the task, whatever the command says", () => {
    const state = shared("editor");
    const sign = (before: WorkspaceState, command: Command): WorkspaceState =>
      applyCommand(before, signCommand(before, command, "me")).state;
    const given = sign(state, assignTo("ana"));
    expect(given.task.get("shared")?.assignerId).toBe("me");
    const value = given.task.get("shared");
    if (value === undefined) {
      throw new Error("No task");
    }
    const forged = sign(
      given,
      putAs("task", { ...value, title: "New", assignerId: "ana" }),
    );
    expect(forged.task.get("shared")?.title).toBe("New");
    expect(forged.task.get("shared")?.assignerId).toBe("me");
    const freed = sign(given, putAs("task", { ...value, assigneeId: null }));
    expect(freed.task.get("shared")?.assignerId).toBeNull();
  });

  it("must have the project, or the task is for anyone", () => {
    const state = shared("editor");
    const after = applyCommand(state, assignTo("ana")).state;
    expect(after.task.get("shared")?.assigneeId).toBe("ana");
    const stranger = applyCommand(after, assignTo("bo")).state;
    expect(stranger.task.get("shared")?.assigneeId).toBeNull();
  });

  it("are cleared when the task moves to a project they do not have", () => {
    const given = applyCommand(shared("editor"), assignTo("ana")).state;
    const { state } = applyCommand(given, move("shared", "mine"));
    expect(state.task.get("shared")?.assigneeId).toBeNull();
  });

  it("keep a task out of other people's daily plan", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");
    const due = { date: "2026-12-17", time: null, recurrence: null, text: "" };
    const dated = applyCommand(shared("editor"), {
      id: nextId(),
      type: "update",
      at: T1,
      target: { kind: "task", id: "shared", changes: { due } },
    }).state;
    const given = applyCommand(dated, assignTo("ana")).state;
    const planned = (state: WorkspaceState, userId: string): number =>
      planFor({ ...state, userId }, now).today.length;
    expect(planned(dated, "me")).toBe(1);
    expect(planned(given, "me")).toBe(0);
    expect(planned(given, "ana")).toBe(1);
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
