/** @file Tests for what each role may change in a shared project. */

import type { Comment, Member, Project, Role } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  AccessCheck,
  Access,
  Planner,
  CommandSigner,
  WorkspaceStates,
  type Command,
  type PutTarget,
  type WorkspaceState,
} from "../src/index.ts";
import { T0, T1, Sample } from "./fixtures.ts";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

/** A project shared with the user, and what they try in it. */
class Shared {
  /** Store an entity of a kind. */
  static putAs<K extends "project" | "task" | "comment">(
    kind: K,
    value: Extract<PutTarget, { kind: K }>["value"],
  ): Command {
    return Sample.put(
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the signature pairs the kind with its value
      { kind, value } as PutTarget,
    );
  }

  /** A comment on the shared task. */
  static comment(authorId: string | undefined, id = "c1"): Comment {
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
  static withMember(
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
    return WorkspaceStates.withChange(state, {
      kind: "member",
      id: entity.id,
      entity,
    });
  }

  /** A workspace with a project shared between Ana, its owner, and `me`. */
  static as(role: Role): WorkspaceState {
    let state = Sample.seeded();
    for (const command of [
      Shared.putAs("project", Sample.project({ id: "team", name: "Team" })),
      Shared.putAs("project", Sample.project({ id: "mine", name: "Mine" })),
      Shared.putAs("task", Sample.task({ id: "shared", projectId: "team" })),
      Shared.putAs("task", Sample.task({ id: "own", projectId: "mine" })),
      Shared.putAs("comment", Shared.comment("ana", "by-ana")),
      Shared.putAs("comment", Shared.comment("me", "by-me")),
      Shared.putAs("comment", Shared.comment(undefined, "by-nobody")),
    ]) {
      state = CommandRunner.applyTo(state, command).state;
    }
    return role === "owner"
      ? Shared.withMember(state, "me", role)
      : Shared.withMember(Shared.withMember(state, "ana", "owner"), "me", role);
  }

  /** The roles that allow a command. */
  static allowedFor(command: Command): Role[] {
    const roles = ["owner", "editor", "commenter", "viewer"] as const;
    return roles.filter((role) => Shared.#allows(role, command));
  }

  /** A command that changes fields of the project everyone is in. */
  static updateProject(changes: Partial<Project>): Command {
    return {
      id: Sample.nextId(),
      type: "update",
      at: T1,
      target: { kind: "project", id: "team", changes },
    };
  }

  /** Move a task to a project. */
  static move(id: string, projectId: string): Command {
    return {
      id: Sample.nextId(),
      type: "update",
      at: T1,
      target: { kind: "task", id, changes: { projectId } },
    };
  }

  /** Delete an entity. */
  static remove(
    kind: "project" | "task" | "comment",
    entityId: string,
  ): Command {
    return { id: Sample.nextId(), type: "delete", at: T1, kind, entityId };
  }

  /** React to a comment, claiming to be someone else. */
  static react(commentId: string, on = true): Command {
    return {
      id: Sample.nextId(),
      type: "react",
      commentId,
      userId: "ana",
      emoji: "👍",
      on,
    };
  }

  /** Whether a role allows a command. */
  static #allows(role: Role, command: Command): boolean {
    const before = Shared.as(role);
    const signed = new CommandSigner(before, "me").sign(command);
    const { state, changes } = CommandRunner.applyTo(before, signed);
    try {
      new AccessCheck(before, "me").check(state, changes);
      return true;
    } catch {
      return false;
    }
  }
}

describe("roles", () => {
  it.each<[string, Command, Role[]]>([
    [
      "add a task",
      Shared.putAs("task", Sample.task({ id: "new", projectId: "team" })),
      ["owner", "editor"],
    ],
    [
      "complete a task",
      {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "shared",
        today: "2026-12-17",
      },
      ["owner", "editor"],
    ],
    ["move a task out", Shared.move("shared", "mine"), ["owner", "editor"]],
    ["move a task in", Shared.move("own", "team"), ["owner", "editor"]],
    [
      "rename the project",
      Shared.updateProject({ name: "Us" }),
      ["owner", "editor"],
    ],
    [
      "archive the project",
      Shared.updateProject({ archivedAt: T1 }),
      ["owner"],
    ],
    ["delete the project", Shared.remove("project", "team"), ["owner"]],
    [
      "delete a task with comments by others",
      Shared.remove("task", "shared"),
      ["owner", "editor"],
    ],
    [
      "comment",
      Shared.putAs("comment", Shared.comment(undefined, "new")),
      ["owner", "editor", "commenter"],
    ],
    [
      "delete their own comment",
      Shared.remove("comment", "by-me"),
      ["owner", "editor", "commenter"],
    ],
    [
      "delete someone else's comment",
      Shared.remove("comment", "by-ana"),
      ["owner"],
    ],
    [
      "edit someone else's comment",
      Shared.putAs("comment", {
        ...Shared.comment("me", "by-ana"),
        body: "Changed",
      }),
      [],
    ],
    [
      "edit a comment from before sharing",
      Shared.putAs("comment", {
        ...Shared.comment("me", "by-nobody"),
        body: "Changed",
      }),
      ["owner"],
    ],
    [
      "react to someone else's comment",
      Shared.react("by-ana"),
      ["owner", "editor", "commenter"],
    ],
    [
      "place the project in their own sidebar",
      Shared.updateProject({
        favorite: true,
        collapsed: true,
        parentId: "mine",
      }),
      ["owner", "editor", "commenter", "viewer"],
    ],
    [
      "change their own project",
      Shared.remove("project", "mine"),
      ["owner", "editor", "commenter", "viewer"],
    ],
  ])("who may %s", (_name, command, roles) => {
    expect(Shared.allowedFor(command)).toStrictEqual(roles);
  });

  it("lists members with the owner first", () => {
    const state = Shared.withMember(Shared.as("viewer"), "bo", "editor");
    expect(
      new Access(state).membersOf("team").map(({ userId }) => userId),
    ).toStrictEqual(["ana", "bo", "me"]);
  });
});

describe("comment authors", () => {
  it("are recorded for a new comment and never change", () => {
    const state = Shared.as("editor");
    const author = (value: Comment): string | undefined => {
      const command = new CommandSigner(state, "me").sign(
        Shared.putAs("comment", value),
      );
      return CommandRunner.applyTo(state, command).state.comment.get(value.id)
        ?.authorId;
    };
    expect(author(Shared.comment("ana", "forged"))).toBe("me");
    expect(author(Shared.comment("me", "by-ana"))).toBe("ana");
    expect(author(Shared.comment("me", "by-nobody"))).toBeUndefined();
  });
});

describe("reactions", () => {
  const apply = (state: WorkspaceState, command: Command): WorkspaceState =>
    CommandRunner.applyTo(state, new CommandSigner(state, "me").sign(command))
      .state;
  const reactions = (state: WorkspaceState): unknown =>
    state.comment.get("by-me")?.reactions;

  it("belong to whoever sends them, once each, and can be taken back", () => {
    const once = apply(Shared.as("commenter"), Shared.react("by-me"));
    expect(reactions(once)).toStrictEqual([{ emoji: "👍", userIds: ["me"] }]);
    expect(reactions(apply(once, Shared.react("by-me")))).toStrictEqual(
      reactions(once),
    );
    expect(reactions(apply(once, Shared.react("by-me", false)))).toStrictEqual(
      [],
    );
  });

  it("stay when the comment is edited, and cannot be made up", () => {
    const once = apply(Shared.as("commenter"), Shared.react("by-me"));
    const forged = {
      ...Shared.comment("me", "by-me"),
      body: "Changed",
      reactions: [{ emoji: "🎉" as const, userIds: ["ana"] }],
    };
    const edited = apply(once, Shared.putAs("comment", forged));
    expect(edited.comment.get("by-me")?.body).toBe("Changed");
    expect(reactions(edited)).toStrictEqual(reactions(once));
    const made = apply(once, Shared.putAs("comment", { ...forged, id: "new" }));
    expect(made.comment.get("new")?.reactions).toBeUndefined();
  });
});

describe("assignees", () => {
  const assignTo = (assigneeId: string): Command => ({
    id: Sample.nextId(),
    type: "update",
    at: T1,
    target: { kind: "task", id: "shared", changes: { assigneeId } },
  });

  it("remember who gave them the task, whatever the command says", () => {
    const state = Shared.as("editor");
    const sign = (before: WorkspaceState, command: Command): WorkspaceState =>
      CommandRunner.applyTo(
        before,
        new CommandSigner(before, "me").sign(command),
      ).state;
    const given = sign(state, assignTo("ana"));
    expect(given.task.get("shared")?.assignerId).toBe("me");
    const value = Sample.task({ ...given.task.get("shared") });
    const forged = sign(
      given,
      Shared.putAs("task", { ...value, title: "New", assignerId: "ana" }),
    );
    expect(forged.task.get("shared")?.title).toBe("New");
    expect(forged.task.get("shared")?.assignerId).toBe("me");
    const freed = sign(
      given,
      Shared.putAs("task", { ...value, assigneeId: null }),
    );
    expect(freed.task.get("shared")?.assignerId).toBeNull();
  });

  it("must have the project, or the task is for anyone", () => {
    const state = Shared.as("editor");
    const after = CommandRunner.applyTo(state, assignTo("ana")).state;
    expect(after.task.get("shared")?.assigneeId).toBe("ana");
    const stranger = CommandRunner.applyTo(after, assignTo("bo")).state;
    expect(stranger.task.get("shared")?.assigneeId).toBeNull();
  });

  it("are cleared when the task moves to a project they do not have", () => {
    const given = CommandRunner.applyTo(
      Shared.as("editor"),
      assignTo("ana"),
    ).state;
    const { state } = CommandRunner.applyTo(
      given,
      Shared.move("shared", "mine"),
    );
    expect(state.task.get("shared")?.assigneeId).toBeNull();
  });

  it("keep a task out of other people's daily plan", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");
    const due = { date: "2026-12-17", time: null, recurrence: null, text: "" };
    const dated = CommandRunner.applyTo(Shared.as("editor"), {
      id: Sample.nextId(),
      type: "update",
      at: T1,
      target: { kind: "task", id: "shared", changes: { due } },
    }).state;
    const given = CommandRunner.applyTo(dated, assignTo("ana")).state;
    const planned = (state: WorkspaceState, userId: string): number =>
      new Planner({ ...state, userId }).plan(now).today.length;
    expect(planned(dated, "me")).toBe(1);
    expect(planned(given, "me")).toBe(0);
    expect(planned(given, "ana")).toBe(1);
  });
});

describe("purging a shared project", () => {
  it("removes its members too", () => {
    const { state } = CommandRunner.applyTo(Shared.as("owner"), {
      id: Sample.nextId(),
      type: "purge",
      kind: "project",
      entityId: "team",
    });
    expect(state.member.size).toBe(0);
  });
});
