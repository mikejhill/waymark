/** @file Tests for shared projects: every member's copy stays the same, and nothing private leaks. */

import { describe, expect, it } from "vitest";

import type { Comment, Project, Role, Section, Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import { harness, type Harness } from "./harness.js";

const AT = "2026-12-17T09:00:00.000Z";
const BASE = { createdAt: AT, updatedAt: AT, deletedAt: null };
const DAY_MS = 24 * 60 * 60 * 1000;

let counter = 0;

/** A unique id. */
function nextId(): string {
  return `x${String(++counter)}`;
}

/** A project. */
function project(id: string, changes: Partial<Project> = {}): Project {
  return {
    ...BASE,
    id,
    name: id,
    description: "",
    color: "teal",
    parentId: null,
    order: "V",
    isInbox: false,
    favorite: false,
    archivedAt: null,
    collapsed: false,
    ...changes,
  };
}

/** A section. */
function section(id: string, projectId: string): Section {
  return {
    ...BASE,
    id,
    projectId,
    name: id,
    order: "V",
    archivedAt: null,
    collapsed: false,
  };
}

/** A task. */
function task(
  id: string,
  projectId: string,
  changes: Partial<Task> = {},
): Task {
  return {
    ...BASE,
    id,
    title: id,
    description: "",
    projectId,
    sectionId: null,
    parentId: null,
    order: "V",
    priority: 4,
    labels: [],
    due: null,
    deadline: null,
    durationMinutes: null,
    uncompletable: false,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
    ...changes,
  };
}

/** A comment on a task. */
function comment(id: string, taskId: string): Comment {
  return { ...BASE, id, taskId, projectId: null, body: id, attachments: [] };
}

/** Three people on one server. */
class Team {
  readonly h: Harness = harness();

  constructor() {
    for (const [index, id] of ["ana", "bo", "cy"].entries()) {
      this.h.store.insertUser({
        id,
        name: id,
        passwordHash: "x",
        createdAt: AT,
        rev: 0,
        owner: index === 0,
      });
      this.h.workspace.initialize(id);
    }
    this.put("ana", { kind: "project", value: project("team") });
    this.put("ana", { kind: "section", value: section("s1", "team") });
    this.put("ana", {
      kind: "task",
      value: task("t1", "team", { sectionId: "s1" }),
    });
    this.put("ana", { kind: "comment", value: comment("c1", "t1") });
  }

  /** Apply a command as someone; returns the reason it was rejected, or null. */
  run(userId: string, command: Command): string | null {
    return this.h.workspace.apply(userId, [command])[0]?.error ?? null;
  }

  /** Store an entity as someone. */
  put(
    userId: string,
    target: Extract<Command, { type: "put" }>["target"],
  ): string | null {
    return this.run(userId, { id: nextId(), type: "put", target });
  }

  /** Change a task as someone. */
  update(userId: string, id: string, changes: Partial<Task>): string | null {
    return this.run(userId, {
      id: nextId(),
      type: "update",
      at: AT,
      target: { kind: "task", id, changes },
    });
  }

  /** Delete or purge something as someone. */
  remove(
    userId: string,
    type: "delete" | "purge" | "restore",
    kind: "task" | "project" | "section",
    entityId: string,
  ): string | null {
    return this.run(
      userId,
      type === "purge"
        ? { id: nextId(), type, kind, entityId }
        : { id: nextId(), type, at: AT, kind, entityId },
    );
  }

  /** Share the team project. */
  share(userId: string, role: Role = "editor"): void {
    this.h.sharing.add("ana", "team", userId, role);
  }

  /** Someone's workspace. */
  state(userId: string): WorkspaceState {
    return this.h.workspace.state(userId);
  }
}

/** What everyone should agree on about the team project. */
function sharedPart(state: WorkspaceState): string {
  const own = state.project.get("team");
  const tasks = [...state.task.values()].filter((t) => t.projectId === "team");
  const ids = new Set(tasks.map(({ id }) => id));
  const byId = (a: { id: string }, b: { id: string }): number =>
    a.id < b.id ? -1 : 1;
  return JSON.stringify([
    [own?.name, own?.color, own?.deletedAt, own?.archivedAt],
    [...state.section.values()]
      .filter((s) => s.projectId === "team")
      .sort(byId)
      .map(({ id, name, deletedAt }) => [id, name, deletedAt]),
    tasks
      .sort(byId)
      .map((t) => [
        t.id,
        t.title,
        t.sectionId,
        t.assigneeId ?? null,
        t.completedAt,
        t.deletedAt,
      ]),
    [...state.comment.values()]
      .filter((c) => ids.has(c.taskId ?? ""))
      .sort(byId)
      .map(({ id, body, reactions, deletedAt }) => [
        id,
        body,
        reactions,
        deletedAt,
      ]),
    [...state.member.values()]
      .sort(byId)
      .map(({ userId, role }) => [userId, role]),
  ]);
}

describe("sharing a project", () => {
  it("gives the new member everything in it, and only that", () => {
    const team = new Team();
    team.put("ana", { kind: "project", value: project("private") });
    team.put("ana", { kind: "task", value: task("secret", "private") });
    team.share("bo");
    expect(sharedPart(team.state("bo"))).toBe(sharedPart(team.state("ana")));
    expect(team.state("bo").project.has("private")).toBe(false);
    expect(team.state("bo").task.has("secret")).toBe(false);
    expect(team.state("cy").project.size).toBe(1);
  });

  it("sends each change to the others at their next revision", () => {
    const team = new Team();
    team.share("bo");
    const rev = team.h.workspace.changesSince("bo", 0).rev;
    team.update("ana", "t1", { title: "Renamed" });
    const { changes } = team.h.workspace.changesSince("bo", rev);
    expect(changes).toMatchObject([
      { kind: "task", id: "t1", entity: { title: "Renamed" } },
    ]);
    team.update("bo", "t1", { title: "By Bo" });
    expect(team.state("ana").task.get("t1")?.title).toBe("By Bo");
  });

  it("keeps each member's own place for the project", () => {
    const team = new Team();
    team.share("bo");
    const update = (userId: string, changes: Partial<Project>): string | null =>
      team.run(userId, {
        id: nextId(),
        type: "update",
        at: AT,
        target: { kind: "project", id: "team", changes },
      });
    update("bo", { favorite: true });
    expect(team.state("ana").project.get("team")?.favorite).toBe(false);
    update("ana", { name: "Crew" });
    expect(team.state("bo").project.get("team")).toMatchObject({
      name: "Crew",
      favorite: true,
    });
  });

  it("refuses the Inbox, strangers, repeats, unknown roles, and anyone but the owner", () => {
    const team = new Team();
    const { sharing } = team.h;
    const inbox = [...team.state("ana").project.values()].find(
      ({ isInbox }) => isInbox,
    );
    expect(() => {
      sharing.add("ana", inbox?.id ?? "", "bo", "editor");
    }).toThrow("Inbox");
    expect(() => {
      sharing.add("ana", "team", "nobody", "editor");
    }).toThrow("No such person");
    expect(() => {
      sharing.add("ana", "team", "bo", "owner");
    }).toThrow("Choose");
    team.share("bo");
    expect(() => {
      team.share("bo");
    }).toThrow("already");
    expect(() => {
      sharing.add("bo", "team", "cy", "editor");
    }).toThrow("owner");
    expect(() => {
      sharing.add("cy", "team", "cy", "editor");
    }).toThrow("No such project");
  });
});

describe("roles", () => {
  it("are checked by the server and can change", () => {
    const team = new Team();
    team.share("bo", "viewer");
    expect(team.update("bo", "t1", { title: "No" })).toMatch(/view/);
    expect(team.state("ana").task.get("t1")?.title).toBe("t1");
    team.h.sharing.setRole("ana", "team", "bo", "editor");
    expect(team.update("bo", "t1", { title: "Yes" })).toBeNull();
    expect(() => {
      team.h.sharing.setRole("bo", "team", "ana", "viewer");
    }).toThrow("owner");
  });

  it("say who wrote each comment, whatever the client claims", () => {
    const team = new Team();
    team.share("bo", "commenter");
    team.put("bo", {
      kind: "comment",
      value: { ...comment("c2", "t1"), authorId: "ana" },
    });
    expect(team.state("ana").comment.get("c2")?.authorId).toBe("bo");
  });
});

describe("moving tasks", () => {
  it("takes a task and its comments out of the others' copies", () => {
    const team = new Team();
    team.share("bo");
    team.put("bo", { kind: "project", value: project("bos") });
    team.update("bo", "t1", { projectId: "bos", sectionId: null });
    expect(team.state("ana").task.has("t1")).toBe(false);
    expect(team.state("ana").comment.has("c1")).toBe(false);
    team.update("bo", "t1", { projectId: "team" });
    expect(team.state("ana").task.has("t1")).toBe(true);
    expect(team.state("ana").comment.get("c1")?.body).toBe("c1");
  });

  it("never replaces a task someone keeps elsewhere", () => {
    const team = new Team();
    team.share("bo");
    team.put("ana", { kind: "project", value: project("private") });
    team.put("ana", { kind: "task", value: task("diary", "private") });
    team.put("bo", {
      kind: "task",
      value: task("diary", "team", { title: "Taken" }),
    });
    expect(team.state("ana").task.get("diary")?.title).toBe("diary");
    team.remove("bo", "purge", "task", "diary");
    expect(team.state("ana").task.has("diary")).toBe(true);
  });
});

describe("leaving", () => {
  it("removes the project from the one who leaves and keeps it for the rest", () => {
    const team = new Team();
    team.share("bo");
    team.share("cy");
    team.put("bo", {
      kind: "project",
      value: project("inside", { parentId: "team" }),
    });
    team.h.sharing.remove("bo", "team", "bo");
    expect(team.state("bo").project.has("team")).toBe(false);
    expect(team.state("bo").project.get("inside")?.parentId).toBeNull();
    expect(team.state("bo").task.size).toBe(0);
    expect(team.state("bo").member.size).toBe(0);
    expect(team.state("ana").member.size).toBe(2);
    expect(team.update("ana", "t1", { title: "Later" })).toBeNull();
    expect(team.state("bo").task.size).toBe(0);
    team.h.sharing.remove("ana", "team", "cy");
    // With one person left, the project is no longer shared.
    expect(team.state("ana").member.size).toBe(0);
    expect(team.state("ana").task.has("t1")).toBe(true);
  });

  it("frees the tasks of the one who leaves", () => {
    const team = new Team();
    team.share("bo");
    team.share("cy");
    team.put("ana", { kind: "task", value: task("t2", "team") });
    team.update("ana", "t1", { assigneeId: "bo" });
    team.update("ana", "t2", { assigneeId: "cy" });
    team.h.sharing.remove("ana", "team", "bo");
    for (const userId of ["ana", "cy"]) {
      const tasks = team.state(userId).task;
      expect(tasks.get("t1")?.assigneeId).toBeNull();
      expect(tasks.get("t2")?.assigneeId).toBe("cy");
    }
  });

  it("is not for the owner, and members cannot remove each other", () => {
    const team = new Team();
    team.share("bo");
    team.share("cy");
    const { sharing } = team.h;
    expect(() => {
      sharing.remove("ana", "team", "ana");
    }).toThrow("owner cannot leave");
    expect(() => {
      sharing.remove("bo", "team", "cy");
    }).toThrow("owner");
  });

  it("passes a removed person's shared projects and files to the others", async () => {
    const team = new Team();
    team.put("bo", { kind: "project", value: project("bos") });
    team.put("bo", { kind: "task", value: task("b1", "bos") });
    const bytes = new Uint8Array([7]);
    const kept = await team.h.files.save("bo", "a.txt", "text/plain", bytes);
    const lost = await team.h.files.save("bo", "b.txt", "text/plain", bytes);
    team.put("bo", {
      kind: "comment",
      value: { ...comment("c9", "b1"), attachments: [kept] },
    });
    team.h.sharing.add("bo", "bos", "ana", "viewer");
    team.h.sharing.add("bo", "bos", "cy", "editor");
    const open = async (userId: string, id: string): Promise<number> =>
      (
        await team.h.files.open(
          userId,
          id,
          team.h.workspace.attachmentIds(userId),
        )
      ).bytes.length;
    expect(await open("cy", kept.id)).toBe(1);
    await expect(open("cy", lost.id)).rejects.toThrow("No such file");
    await team.h.people.remove("ana", "bo");
    expect(
      [...team.state("ana").member.values()].map(({ userId, role }) => [
        userId,
        role,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["cy", "owner"],
        ["ana", "viewer"],
      ]),
    );
    expect(await open("cy", kept.id)).toBe(1);
  });
});

describe("reminders", () => {
  it("go to the person a task is for", () => {
    const team = new Team();
    team.share("bo");
    team.h.reminders.check();
    const due = new Date(team.h.clock.now().getTime() + 60_000);
    const iso = due.toISOString();
    team.update("ana", "t1", {
      assigneeId: "bo",
      due: {
        date: iso.slice(0, 10),
        time: iso.slice(11, 16),
        recurrence: null,
        text: "",
      },
      reminders: [{ kind: "before", minutes: 0 }],
    });
    team.h.clock.advance(5 * 60_000);
    team.h.reminders.check();
    const reminders = (userId: string): number =>
      [...team.state(userId).notification.values()].filter(
        ({ event }) => event === undefined,
      ).length;
    expect(reminders("bo")).toBe(1);
    expect(reminders("ana")).toBe(0);
  });
});

describe("news", () => {
  /** What someone was told, oldest first. */
  const told = (team: Team, userId: string): unknown[] =>
    [...team.state(userId).notification.values()].map(
      ({ event, actor, title, text }) => [event, actor, title, text],
    );
  const say = (id: string, body: string, taskId = "t1"): Comment => ({
    ...comment(id, taskId),
    body,
  });

  /** Ana's project shared with Bo and Cy, with the news of that cleared away. */
  function shared(): Team {
    const team = new Team();
    team.share("bo");
    team.share("cy");
    for (const userId of ["bo", "cy"]) {
      expect(told(team, userId)).toEqual([["shared", "ana", "team", ""]]);
      const [id = ""] = team.state(userId).notification.keys();
      team.run(userId, {
        id: nextId(),
        type: "purge",
        kind: "notification",
        entityId: id,
      });
    }
    return team;
  }

  it("goes to the one given a task, and back when it is done", () => {
    const team = shared();
    team.update("ana", "t1", { assigneeId: "bo" });
    team.update("ana", "t1", { title: "Dig" });
    expect(told(team, "bo")).toEqual([["assigned", "ana", "t1", ""]]);
    team.run("bo", {
      id: nextId(),
      type: "complete",
      at: AT,
      taskId: "t1",
      today: "2026-12-17",
    });
    expect(told(team, "ana")).toEqual([["completed", "bo", "Dig", ""]]);
    expect(told(team, "bo")).toHaveLength(1);
    expect(told(team, "cy")).toEqual([]);
  });

  it("goes to people who follow a comment's task, and to anyone it mentions", () => {
    const team = shared();
    team.put("bo", { kind: "comment", value: say("c2", "Ready?\nI am") });
    expect(told(team, "ana")).toEqual([
      ["commented", "bo", "t1", "Ready? I am"],
    ]);
    expect(told(team, "cy")).toEqual([]);
    team.put("ana", { kind: "comment", value: say("c3", "Ask +cy") });
    expect(told(team, "cy")).toEqual([["mentioned", "ana", "t1", "Ask +cy"]]);
    expect(told(team, "bo")).toEqual([["commented", "ana", "t1", "Ask +cy"]]);
    team.put("ana", { kind: "comment", value: say("c3", "Do ask +cy") });
    expect(told(team, "cy")).toHaveLength(1);
  });

  it("covers comments on the project itself, and shortens long ones", () => {
    const team = shared();
    team.put("ana", {
      kind: "comment",
      value: {
        ...say("c4", `+bo ${"word ".repeat(100)}`),
        taskId: null,
        projectId: "team",
      },
    });
    const [note] = team.state("bo").notification.values();
    expect(note).toMatchObject({ taskId: null, projectId: "team" });
    expect(note?.text).toHaveLength(200);
    team.h.sharing.remove("ana", "team", "bo");
    expect(team.state("bo").notification.size).toBe(0);
  });

  it("leaves out what someone turned off", () => {
    const team = shared();
    team.put("bo", {
      kind: "setting",
      value: { ...BASE, id: "mutedNews", value: "assigned,commented" },
    });
    team.update("ana", "t1", { assigneeId: "bo" });
    expect(told(team, "bo")).toEqual([]);
  });

  it("is delivered only once the changes are kept", () => {
    const team = shared();
    const delivered: string[] = [];
    team.h.workspace.onNews((userId) => delivered.push(userId));
    expect(() =>
      team.h.workspace.atomically(() => {
        team.h.workspace.tell("bo", "ana", [
          {
            event: "assigned",
            taskId: "t1",
            projectId: null,
            title: "Dig",
            text: "",
          },
        ]);
        throw new Error("Disk full");
      }),
    ).toThrow("Disk full");
    expect(told(team, "bo")).toEqual([]);
    team.update("ana", "t1", { assigneeId: "bo" });
    expect(delivered).toEqual(["bo"]);
  });
});

describe("deleting a shared project", () => {
  it("trashes, restores, and finally purges every copy", () => {
    const team = new Team();
    team.share("bo");
    expect(team.remove("bo", "delete", "project", "team")).toMatch(/owner/);
    team.remove("ana", "delete", "project", "team");
    expect(team.state("bo").project.get("team")?.deletedAt).toBe(AT);
    team.remove("ana", "restore", "project", "team");
    expect(team.state("bo").project.get("team")?.deletedAt).toBeNull();
    team.remove("ana", "delete", "project", "team");
    team.h.clock.advance(31 * DAY_MS);
    team.h.workspace.purgeExpiredTrash();
    for (const userId of ["ana", "bo"]) {
      expect(team.state(userId).project.size).toBe(1);
      expect(team.state(userId).task.size).toBe(0);
      expect(team.state(userId).member.size).toBe(0);
    }
  });
});

describe("every member's copy", () => {
  it("stays the same through a long run of random changes", () => {
    const team = new Team();
    team.share("bo");
    team.share("cy");
    for (const userId of ["ana", "bo", "cy"]) {
      team.put(userId, { kind: "project", value: project(`${userId}-own`) });
    }
    // A small linear congruential generator keeps the run the same every time.
    let seed = 42;
    const pick = <T>(items: readonly T[]): T => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return items[Math.floor((seed / 2_147_483_648) * items.length)] as T;
    };
    for (let step = 0; step < 400; step++) {
      const userId = pick(["ana", "bo", "cy"]);
      const tasks = [...team.state(userId).task.values()];
      const id = tasks.length === 0 ? "none" : pick(tasks).id;
      const actions = [
        () => team.put(userId, { kind: "task", value: task(nextId(), "team") }),
        () =>
          team.put(userId, { kind: "comment", value: comment(nextId(), id) }),
        () => team.update(userId, id, { title: nextId() }),
        () => team.update(userId, id, { collapsed: true }),
        () => team.update(userId, id, { assigneeId: pick(["ana", "bo"]) }),
        () =>
          team.update(userId, id, {
            projectId: pick(["team", `${userId}-own`]),
            sectionId: null,
          }),
        () =>
          team.run(userId, {
            id: nextId(),
            type: "react",
            commentId: pick([...team.state(userId).comment.keys(), "none"]),
            userId,
            emoji: "👍",
            on: pick([true, false]),
          }),
        () => team.remove(userId, pick(["delete", "restore"]), "task", id),
        () => team.remove(userId, "purge", "task", id),
      ];
      pick(actions)();
      const expected = sharedPart(team.state("ana"));
      expect(sharedPart(team.state("bo"))).toBe(expected);
      expect(sharedPart(team.state("cy"))).toBe(expected);
    }
    // What is in memory must match what is stored.
    const before = sharedPart(team.state("bo"));
    team.h.workspace.invalidate();
    expect(sharedPart(team.state("bo"))).toBe(before);
  });
});
