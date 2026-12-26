/** @file Tests for the history: what is recorded, who can read it, and when it goes away. */

import {
  activityPhrase,
  type Activity,
  type HistoryFilter,
} from "@waymark/core";
import { describe, expect, it } from "vitest";

import { HistoryService } from "../src/history/index.ts";
import {
  AT,
  comment,
  Group,
  nextId,
  project,
  section,
  task,
} from "./sharing-fixtures.ts";

const ALL: HistoryFilter = {
  projectId: null,
  taskId: null,
  actorId: null,
  event: null,
  before: null,
};

/** Someone's history, newest first. */
function entries(
  group: Group,
  userId: string,
  filter: Partial<HistoryFilter> = {},
): readonly Activity[] {
  const history = new HistoryService(group.h.store, group.h.workspace);
  return history.read(userId, { ...ALL, ...filter }).entries;
}

/** Entries as sentences, oldest first. */
function told(
  group: Group,
  userId: string,
  filter: Partial<HistoryFilter> = {},
): string[] {
  return entries(group, userId, filter)
    .map((entry) => {
      const { before, after } = activityPhrase(entry);
      return `${entry.actor} ${before} ${entry.title}${after}`;
    })
    .reverse();
}

describe("what is recorded", () => {
  it("is each thing someone did, in their words", () => {
    const group = new Group();
    group.put("ana", { kind: "project", value: project("home") });
    group.update("ana", "t1", { title: "Paint", priority: 1 });
    group.update("ana", "t1", { projectId: "home", sectionId: null });
    group.run("ana", {
      id: nextId(),
      type: "complete",
      at: AT,
      taskId: "t1",
      today: "2026-12-17",
    });
    group.run("ana", {
      id: nextId(),
      type: "uncomplete",
      at: AT,
      taskId: "t1",
    });
    expect(told(group, "ana")).toStrictEqual([
      "ana added team",
      "ana added s1",
      "ana added t1",
      "ana commented on t1: c1",
      "ana added home",
      "ana changed the title and priority of Paint",
      "ana moved Paint to home",
      "ana completed Paint",
      "ana reopened Paint",
    ]);
  });

  it("is one entry when a project goes to the trash with its tasks", () => {
    const group = new Group();
    group.remove("ana", "delete", "project", "team");
    group.remove("ana", "restore", "project", "team");
    expect(told(group, "ana").slice(4)).toStrictEqual([
      "ana deleted team",
      "ana restored team",
    ]);
  });

  it("is not folding, favorites, order, or reactions", () => {
    const group = new Group();
    const count = entries(group, "ana").length;
    group.update("ana", "t1", { collapsed: true, order: "k" });
    group.run("ana", {
      id: nextId(),
      type: "update",
      at: AT,
      target: { kind: "project", id: "team", changes: { favorite: true } },
    });
    group.run("ana", {
      id: nextId(),
      type: "react",
      commentId: "c1",
      userId: "ana",
      emoji: "👍",
      on: true,
    });
    expect(entries(group, "ana")).toHaveLength(count);
  });

  it("is nothing for a command that was refused", () => {
    const group = new Group();
    group.share("bo", "viewer");
    const count = entries(group, "ana").length;
    group.update("bo", "t1", { title: "Mine now" });
    expect(entries(group, "ana")).toHaveLength(count);
  });

  it("is completing each time for a repeating task", () => {
    const group = new Group();
    group.update("ana", "t1", {
      due: {
        date: "2026-12-17",
        time: null,
        text: "every day",
        recurrence: {
          basis: "schedule",
          frequency: "day",
          interval: 1,
          weekdays: [],
          monthDays: [],
          nthWeekday: null,
          month: null,
          anchor: "2026-12-17",
          until: null,
        },
      },
    });
    for (let day = 0; day < 2; day++) {
      group.run("ana", {
        id: nextId(),
        type: "complete",
        at: AT,
        taskId: "t1",
        today: "2026-12-17",
      });
    }
    expect(entries(group, "ana", { event: "completed" }).length).toBe(2);
  });
});

describe("who can read it", () => {
  it("is whoever has the project now, from its start", () => {
    const group = new Group();
    group.put("ana", { kind: "project", value: project("private") });
    group.share("bo");
    expect(told(group, "bo")).toStrictEqual([
      "ana added team",
      "ana added s1",
      "ana added t1",
      "ana commented on t1: c1",
      "ana added bo to team",
    ]);
    expect(told(group, "cy")).toStrictEqual([]);
    group.h.sharing.remove("bo", "team", "bo");
    expect(told(group, "bo")).toStrictEqual([]);
    expect(told(group, "ana").at(-1)).toBe("bo left team");
  });

  it("does not let a filter name a project they do not have", () => {
    const group = new Group();
    expect(entries(group, "bo", { projectId: "team" })).toStrictEqual([]);
    expect(entries(group, "bo", { taskId: "t1" })).toStrictEqual([]);
  });

  it("does not show what happened to a task before it was shared", () => {
    const group = new Group();
    group.share("bo");
    group.put("ana", { kind: "project", value: project("private") });
    group.put("ana", { kind: "task", value: task("secret", "private") });
    group.update("ana", "secret", { title: "Gift" });
    group.update("ana", "secret", { projectId: "team" });
    expect(told(group, "bo", { taskId: "secret" })).toStrictEqual([
      "ana moved Gift to team",
    ]);
    expect(told(group, "ana", { taskId: "secret" })).toStrictEqual([
      "ana added secret",
      "ana changed the title of Gift",
      "ana moved Gift to team",
    ]);
  });
});

describe("a task that leaves a shared project", () => {
  it("says so there, without naming where it went", () => {
    const group = new Group();
    group.share("bo");
    group.put("ana", { kind: "project", value: project("private") });
    group.update("ana", "t1", { projectId: "private", sectionId: null });
    expect(told(group, "bo").at(-1)).toBe("ana moved t1 out of team");
    expect(told(group, "ana").slice(-2)).toStrictEqual([
      "ana moved t1 out of team",
      "ana moved t1 to private",
    ]);
  });
});

describe("filters and pages", () => {
  it("narrow by project, task, person, and event", () => {
    const group = new Group();
    group.share("bo");
    group.put("bo", { kind: "comment", value: comment("c2", "t1") });
    group.put("bo", { kind: "section", value: section("s2", "team") });
    expect(told(group, "ana", { actorId: "bo" })).toStrictEqual([
      "bo commented on t1: c2",
      "bo added s2",
    ]);
    expect(
      told(group, "ana", { taskId: "t1", event: "commented" }),
    ).toStrictEqual(["ana commented on t1: c1", "bo commented on t1: c2"]);
  });

  it("come in pages that do not overlap", () => {
    const group = new Group();
    const history = new HistoryService(group.h.store, group.h.workspace);
    for (let i = 0; i < 60; i++) {
      group.update("ana", "t1", { title: `Title ${String(i)}` });
    }
    const first = history.read("ana", ALL);
    const before = first.entries.at(-1)?.seq ?? 0;
    const second = history.read("ana", { ...ALL, before });
    expect([first.entries.length, first.more]).toStrictEqual([50, true]);
    expect([second.entries.length, second.more]).toStrictEqual([14, false]);
    expect(second.entries[0]?.seq).toBeLessThan(before);
  });
});

describe("when it goes away", () => {
  it("is with what was deleted for good", () => {
    const group = new Group();
    group.remove("ana", "purge", "task", "t1");
    expect(told(group, "ana")).toStrictEqual([
      "ana added team",
      "ana added s1",
    ]);
    group.remove("ana", "purge", "project", "team");
    expect(told(group, "ana")).toStrictEqual([]);
  });

  it("is with the account of the last person who had the project", async () => {
    const group = new Group();
    group.share("bo");
    group.put("bo", { kind: "project", value: project("bos") });
    await group.h.people.remove("ana", "bo");
    const ids = ["team", "bos"];
    const rows = group.h.store.activity({
      ...ALL,
      projectIds: ids,
      limit: 100,
    });
    expect(new Set(rows.map(({ projectId }) => projectId))).toStrictEqual(
      new Set(["team"]),
    );
    expect(told(group, "ana").at(-1)).toBe("bo left team");
  });
});

describe("the tally of completions", () => {
  /** Complete a task as someone, on the day they see. */
  function complete(
    group: Group,
    userId: string,
    taskId: string,
    today: string,
  ): void {
    group.run(userId, {
      id: nextId(),
      type: "complete",
      at: AT,
      taskId,
      today,
    });
  }

  it("counts by person, day, and project", () => {
    const group = new Group();
    group.share("bo");
    group.put("ana", { kind: "task", value: task("t2", "team") });
    group.put("ana", { kind: "task", value: task("t3", "team") });
    complete(group, "ana", "t1", "2026-12-16");
    complete(group, "ana", "t2", "2026-12-16");
    complete(group, "bo", "t3", "2026-12-17");
    expect(group.h.store.completionTallies("ana")).toStrictEqual([
      { day: "2026-12-16", projectId: "team", count: 2 },
    ]);
    expect(group.h.store.completionTallies("bo")).toStrictEqual([
      { day: "2026-12-17", projectId: "team", count: 1 },
    ]);
  });

  it("takes back a task that is reopened", () => {
    const group = new Group();
    complete(group, "ana", "t1", "2026-12-16");
    group.run("ana", {
      id: nextId(),
      type: "uncomplete",
      at: AT,
      taskId: "t1",
    });
    expect(group.h.store.completionTallies("ana")).toStrictEqual([]);
  });

  it("takes back a repeating task when completing it is undone", () => {
    const group = new Group();
    const due = {
      date: "2026-12-16",
      time: null,
      text: "every day",
      recurrence: {
        basis: "schedule",
        frequency: "day",
        interval: 1,
        weekdays: [],
        monthDays: [],
        nthWeekday: null,
        month: null,
        anchor: "2026-12-16",
        until: null,
      },
    } as const;
    group.update("ana", "t1", { due });
    complete(group, "ana", "t1", "2026-12-16");
    complete(group, "ana", "t1", "2026-12-17");
    group.update("ana", "t1", { due, completionCount: 1 });
    expect(group.h.store.completionTallies("ana")).toStrictEqual([
      { day: "2026-12-16", projectId: "team", count: 1 },
    ]);
  });

  it("keeps the day but not the project when that is deleted for good", () => {
    const group = new Group();
    complete(group, "ana", "t1", "2026-12-16");
    group.remove("ana", "purge", "project", "team");
    expect(group.h.store.completionTallies("ana")).toStrictEqual([
      { day: "2026-12-16", projectId: null, count: 1 },
    ]);
  });
});
