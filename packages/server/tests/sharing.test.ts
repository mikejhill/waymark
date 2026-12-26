/** @file Tests for shared projects: every member's copy stays the same, and nothing private leaks. */

import type { Comment, Project } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { Dice, Ids } from "./harness.ts";
import { Made, Group } from "./sharing-fixtures.ts";

describe("sharing a project", () => {
  it("gives the new member everything in it, and only that", () => {
    const team = new Group();
    team.put("ana", { kind: "project", value: Made.project("private") });
    team.put("ana", { kind: "task", value: Made.task("secret", "private") });
    team.share("bo");
    expect(Made.sharedPart(team.state("bo"))).toBe(
      Made.sharedPart(team.state("ana")),
    );
    expect(team.state("bo").project.has("private")).toBe(false);
    expect(team.state("bo").task.has("secret")).toBe(false);
    expect(team.state("cy").project.size).toBe(1);
  });

  it("sends each change to the others at their next revision", () => {
    const team = new Group();
    team.share("bo");
    const { rev, epoch } = team.h.workspace.changesSince("bo", 0);
    team.update("ana", "t1", { title: "Renamed" });
    const { changes } = team.h.workspace.changesSince("bo", rev, epoch);
    expect(changes).toMatchObject([
      { kind: "task", id: "t1", entity: { title: "Renamed" } },
    ]);
    team.update("bo", "t1", { title: "By Bo" });
    expect(team.state("ana").task.get("t1")?.title).toBe("By Bo");
  });

  it("keeps each member's own place for the project", () => {
    const team = new Group();
    team.share("bo");
    const update = (userId: string, changes: Partial<Project>): string | null =>
      team.run(userId, {
        id: Ids.next(),
        type: "update",
        at: Made.at,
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
    const team = new Group();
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
    const team = new Group();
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
    const team = new Group();
    team.share("bo", "commenter");
    team.put("bo", {
      kind: "comment",
      value: { ...Made.comment("c2", "t1"), authorId: "ana" },
    });
    expect(team.state("ana").comment.get("c2")?.authorId).toBe("bo");
  });
});

describe("moving tasks", () => {
  it("takes a task and its comments out of the others' copies", () => {
    const team = new Group();
    team.share("bo");
    team.put("bo", { kind: "project", value: Made.project("bos") });
    team.update("bo", "t1", { projectId: "bos", sectionId: null });
    expect(team.state("ana").task.has("t1")).toBe(false);
    expect(team.state("ana").comment.has("c1")).toBe(false);
    team.update("bo", "t1", { projectId: "team" });
    expect(team.state("ana").task.has("t1")).toBe(true);
    expect(team.state("ana").comment.get("c1")?.body).toBe("c1");
  });

  it("never replaces a task someone keeps elsewhere", () => {
    const team = new Group();
    team.share("bo");
    team.put("ana", { kind: "project", value: Made.project("private") });
    team.put("ana", { kind: "task", value: Made.task("diary", "private") });
    team.put("bo", {
      kind: "task",
      value: Made.task("diary", "team", { title: "Taken" }),
    });
    expect(team.state("ana").task.get("diary")?.title).toBe("diary");
    team.remove("bo", "purge", "task", "diary");
    expect(team.state("ana").task.has("diary")).toBe(true);
  });
});

describe("leaving", () => {
  it("removes the project from the one who leaves and keeps it for the rest", () => {
    const team = new Group();
    team.share("bo");
    team.share("cy");
    team.put("bo", {
      kind: "project",
      value: Made.project("inside", { parentId: "team" }),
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
    const team = new Group();
    team.share("bo");
    team.share("cy");
    team.put("ana", { kind: "task", value: Made.task("t2", "team") });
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
    const team = new Group();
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
    const team = new Group();
    team.put("bo", { kind: "project", value: Made.project("bos") });
    team.put("bo", { kind: "task", value: Made.task("b1", "bos") });
    const bytes = new Uint8Array([7]);
    const kept = await team.h.files.save("bo", "a.txt", "text/plain", bytes);
    const lost = await team.h.files.save("bo", "b.txt", "text/plain", bytes);
    team.put("bo", {
      kind: "comment",
      value: { ...Made.comment("c9", "b1"), attachments: [kept] },
    });
    team.h.sharing.add("bo", "bos", "ana", "viewer");
    team.h.sharing.add("bo", "bos", "cy", "editor");
    const open = async (userId: string, id: string): Promise<number> =>
      (
        await team.h.files.open(
          userId,
          id,
          team.h.workspace.attachments.idsOf(userId),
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
    ).toStrictEqual(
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
    const team = new Group();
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
  const told = (team: Group, userId: string): unknown[] =>
    [...team.state(userId).notification.values()].map(
      ({ event, actor, title, text }) => [event, actor, title, text],
    );
  const say = (id: string, body: string, taskId = "t1"): Comment => ({
    ...Made.comment(id, taskId),
    body,
  });

  /** Ana's project shared with Bo and Cy, with the news of that cleared away. */
  function shared(): Group {
    const team = new Group();
    team.share("bo");
    team.share("cy");
    for (const userId of ["bo", "cy"]) {
      expect(told(team, userId)).toStrictEqual([["shared", "ana", "team", ""]]);
      const [id = ""] = team.state(userId).notification.keys();
      team.run(userId, {
        id: Ids.next(),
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
    expect(told(team, "bo")).toStrictEqual([["assigned", "ana", "t1", ""]]);
    team.run("bo", {
      id: Ids.next(),
      type: "complete",
      at: Made.at,
      taskId: "t1",
      today: "2026-12-17",
    });
    expect(told(team, "ana")).toStrictEqual([["completed", "bo", "Dig", ""]]);
    expect(told(team, "bo")).toHaveLength(1);
    expect(told(team, "cy")).toStrictEqual([]);
  });

  it("goes to people who follow a comment's task, and to anyone it mentions", () => {
    const team = shared();
    team.put("bo", { kind: "comment", value: say("c2", "Ready?\nI am") });
    expect(told(team, "ana")).toStrictEqual([
      ["commented", "bo", "t1", "Ready? I am"],
    ]);
    expect(told(team, "cy")).toStrictEqual([]);
    team.put("ana", { kind: "comment", value: say("c3", "Ask +cy") });
    expect(told(team, "cy")).toStrictEqual([
      ["mentioned", "ana", "t1", "Ask +cy"],
    ]);
    expect(told(team, "bo")).toStrictEqual([
      ["commented", "ana", "t1", "Ask +cy"],
    ]);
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
      value: { ...Made.base, id: "mutedNews", value: "assigned,commented" },
    });
    team.update("ana", "t1", { assigneeId: "bo" });
    expect(told(team, "bo")).toStrictEqual([]);
  });

  it("is delivered only once the changes are kept", () => {
    const team = shared();
    const delivered: string[] = [];
    team.h.workspace.transactions.onNews((userId) => delivered.push(userId));
    expect(() =>
      team.h.workspace.transactions.run(() => {
        team.h.workspace.transactions.tell("bo", "ana", [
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
    expect(told(team, "bo")).toStrictEqual([]);
    team.update("ana", "t1", { assigneeId: "bo" });
    expect(delivered).toStrictEqual(["bo"]);
  });
});

describe("deleting a shared project", () => {
  it("trashes, restores, and finally purges every copy", () => {
    const team = new Group();
    team.share("bo");
    expect(team.remove("bo", "delete", "project", "team")).toMatch(/owner/);
    team.remove("ana", "delete", "project", "team");
    expect(team.state("bo").project.get("team")?.deletedAt).toBe(Made.at);
    team.remove("ana", "restore", "project", "team");
    expect(team.state("bo").project.get("team")?.deletedAt).toBeNull();
    team.remove("ana", "delete", "project", "team");
    team.h.clock.advance(31 * Made.dayMs);
    team.h.workspace.upkeep.purgeExpiredTrash();
    for (const userId of ["ana", "bo"]) {
      expect(team.state(userId).project.size).toBe(1);
      expect(team.state(userId).task.size).toBe(0);
      expect(team.state(userId).member.size).toBe(0);
    }
  });

  it("is forgotten after a year, also for someone who never changed anything", () => {
    const team = new Group();
    team.share("bo");
    const { rev, epoch } = team.h.workspace.changesSince("bo", 0);
    team.remove("ana", "purge", "project", "team");
    const since = (): { reset: boolean; gone: number } => {
      const { reset, changes } = team.h.workspace.changesSince(
        "bo",
        rev,
        epoch,
      );
      const gone = changes.filter(({ entity }) => entity === null).length;
      return { reset, gone };
    };
    expect(since().reset).toBe(false);
    expect(since().gone).toBeGreaterThan(0);
    team.h.clock.advance(366 * Made.dayMs);
    team.h.workspace.upkeep.forgetOldChanges();
    expect(since()).toStrictEqual({ reset: true, gone: 0 });
  });
});

describe("every member's copy", () => {
  it("stays the same through a long run of random changes", () => {
    const team = new Group();
    team.share("bo");
    team.share("cy");
    for (const userId of ["ana", "bo", "cy"]) {
      team.put(userId, {
        kind: "project",
        value: Made.project(`${userId}-own`),
      });
    }
    const dice = new Dice(42);
    for (let step = 0; step < 400; step++) {
      const userId = dice.pick(["ana", "bo", "cy"]);
      const tasks = [...team.state(userId).task.values()];
      const id = tasks.length === 0 ? "none" : dice.pick(tasks).id;
      const actions = [
        () =>
          team.put(userId, {
            kind: "task",
            value: Made.task(Ids.next(), "team"),
          }),
        () =>
          team.put(userId, {
            kind: "comment",
            value: Made.comment(Ids.next(), id),
          }),
        () => team.update(userId, id, { title: Ids.next() }),
        () => team.update(userId, id, { collapsed: true }),
        () => team.update(userId, id, { assigneeId: dice.pick(["ana", "bo"]) }),
        () =>
          team.update(userId, id, {
            projectId: dice.pick(["team", `${userId}-own`]),
            sectionId: null,
          }),
        () =>
          team.run(userId, {
            id: Ids.next(),
            type: "react",
            commentId: dice.pick([
              ...team.state(userId).comment.keys(),
              "none",
            ]),
            userId,
            emoji: "👍",
            on: dice.pick([true, false]),
          }),
        () => team.remove(userId, dice.pick(["delete", "restore"]), "task", id),
        () => team.remove(userId, "purge", "task", id),
      ];
      dice.pick(actions)();
      const expected = Made.sharedPart(team.state("ana"));
      expect(Made.sharedPart(team.state("bo"))).toBe(expected);
      expect(Made.sharedPart(team.state("cy"))).toBe(expected);
    }
    // What is in memory must match what is stored.
    const before = Made.sharedPart(team.state("bo"));
    team.h.workspace.invalidate();
    expect(Made.sharedPart(team.state("bo"))).toBe(before);
  });
});

describe("what belongs to someone else", () => {
  it("cannot be reached by using its id", () => {
    const team = new Group();
    expect(
      team.put("bo", { kind: "project", value: Made.project("team") }),
    ).toBe("That id is already used");
    const own = [...team.state("bo").project.keys()][0] ?? "";
    expect(team.put("bo", { kind: "task", value: Made.task("t1", own) })).toBe(
      "That id is already used",
    );
    expect(
      team.put("bo", { kind: "task", value: Made.task("bo-1", own) }),
    ).toBe(null);
  });

  it("stays out of reach when a comment names its file", async () => {
    const team = new Group();
    const { files } = team.h;
    const file = await files.save(
      "ana",
      "plan.txt",
      "text/plain",
      new Uint8Array([1]),
    );
    const attach = (
      userId: string,
      id: string,
      taskId: string,
    ): string | null =>
      team.put(userId, {
        kind: "comment",
        value: { ...Made.comment(id, taskId), attachments: [file] },
      });
    const own = [...team.state("bo").project.keys()][0] ?? "";
    team.put("bo", { kind: "task", value: Made.task("bo-1", own) });
    expect(attach("bo", "c-bo", "bo-1")).toBe(
      "An attached file is not on the server; attach it again",
    );
    const open = async (userId: string): ReturnType<typeof files.open> =>
      files.open(userId, file.id, team.h.workspace.attachments.idsOf(userId));
    await expect(open("bo")).rejects.toThrow("No such file");

    expect(attach("ana", "c-ana", "t1")).toBeNull();
    team.share("bo");
    expect((await open("bo")).bytes).toHaveLength(1);
    expect(attach("bo", "c-bo2", "bo-1")).toBeNull();
  });
});
