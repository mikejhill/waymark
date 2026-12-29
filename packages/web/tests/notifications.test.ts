/** @file Tests for reading, snoozing, and scheduling around notifications. */

import assert from "node:assert/strict";

import { AccountSettings } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  NotificationChanges,
  NotificationLists,
  EntityActions,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Makes a workspace with reminders. */
class Reminded {
  static readonly minute = 60_000;

  /** A workspace with two tasks and a notification about each, in UTC. */
  static workspace(): Workspace {
    const ws = new Workspace();
    ws.run(new NotificationChanges(ws.context()).setTimeZone("UTC"));
    for (const [title, at] of [
      ["Early", "2026-12-17T08:00:00.000Z"],
      ["Late", "2026-12-17T09:00:00.000Z"],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(title),
          Workspaces.noDefaults,
        ),
      );
      const value = {
        id: `n-${title}`,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        taskId: ws.task(title).id,
        title,
        at,
        readAt: null,
        snoozedUntil: null,
      };
      ws.run([
        { id: at, type: "put", target: { kind: "notification", value } },
      ]);
    }
    return ws;
  }

  /** Titles of the notifications. */
  static titles(list: readonly { readonly title: string }[]): string[] {
    return list.map((notification) => notification.title);
  }
}

describe("notification list", () => {
  it("shows the newest first", () => {
    expect(
      Reminded.titles(
        new NotificationLists(Reminded.workspace().state).shown(),
      ),
    ).toStrictEqual(["Late", "Early"]);
  });

  it("keeps read notifications but stops counting them", () => {
    const ws = Reminded.workspace();
    ws.run(
      new NotificationChanges(ws.context()).markRead(
        new NotificationLists(ws.state).unread().slice(0, 1),
      ),
    );
    expect(
      Reminded.titles(new NotificationLists(ws.state).unread()),
    ).toStrictEqual(["Early"]);
    expect(new NotificationLists(ws.state).shown()).toHaveLength(2);
    expect(
      new NotificationChanges(ws.context()).markRead(
        new NotificationLists(ws.state).shown(),
      ),
    ).toHaveLength(1);
  });

  it("hides a snoozed notification and those of tasks in the trash", () => {
    const ws = Reminded.workspace();
    const [late] = new NotificationLists(ws.state).shown();
    assert.ok(late !== undefined);
    const until = new Date(ws.now.getTime() + Reminded.minute);
    ws.run(new NotificationChanges(ws.context()).snooze(late, until));
    expect(
      Reminded.titles(new NotificationLists(ws.state).shown()),
    ).toStrictEqual(["Early"]);
    ws.run(new EntityActions(ws.context()).trash("task", ws.task("Early").id));
    expect(new NotificationLists(ws.state).shown()).toStrictEqual([]);
  });
});

describe("snooze phrases", () => {
  it.each([
    ["10m", 10],
    ["2h", 120],
  ])("counts %s from now", (phrase, minutes) => {
    const ws = Reminded.workspace();
    expect(
      new NotificationLists(ws.state).snoozeUntil(ws.now, phrase)?.getTime(),
    ).toBe(ws.now.getTime() + minutes * Reminded.minute);
  });

  it("reads a date and time in the account's time zone", () => {
    const ws = Reminded.workspace();
    const until = new NotificationLists(ws.state).snoozeUntil(
      ws.now,
      "jan 5 2027 at 9am",
    );
    expect(until?.toISOString()).toBe("2027-01-05T09:00:00.000Z");
  });

  it.each(["", "later", "0m", "jan 5 2020 at 9am", "10m please"])(
    "rejects %j",
    (phrase) => {
      const ws = Reminded.workspace();
      expect(
        new NotificationLists(ws.state).snoozeUntil(ws.now, phrase),
      ).toBeNull();
    },
  );
});

describe("the next reminder", () => {
  const now = new Date("2026-12-18T08:29:30.000Z");

  it("is the earliest one in the window", () => {
    const ws = Reminded.workspace();
    for (const line of ["One !jan 5 2027 at 9am", "Two dec 18 2026 at 9am"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    expect(
      new NotificationLists(ws.state)
        .nextReminder(now, Reminded.minute)
        ?.toISOString(),
    ).toBe("2026-12-18T08:30:00.000Z");
    ws.run(new NotificationChanges(ws.context()).setAutoReminder("off"));
    expect(
      new NotificationLists(ws.state).nextReminder(now, Reminded.minute),
    ).toBeNull();
  });

  it("includes the end of a snooze", () => {
    const ws = Reminded.workspace();
    const [late] = new NotificationLists(ws.state).shown();
    const until = new Date(now.getTime() + 10_000);
    assert.ok(late !== undefined);
    ws.run(new NotificationChanges(ws.context()).snooze(late, until));
    expect(
      new NotificationLists(ws.state).nextReminder(now, Reminded.minute),
    ).toStrictEqual(until);
  });
});

describe("the daily plan", () => {
  it("counts as the next reminder until it arrives", () => {
    const ws = Reminded.workspace();
    ws.run(new NotificationChanges(ws.context()).setDailyPlan("10:00"));
    const before = new Date("2026-12-17T09:30:00.000Z");
    const at = new Date("2026-12-17T10:00:00.000Z");
    expect(
      new NotificationLists(ws.state).nextReminder(
        before,
        60 * Reminded.minute,
      ),
    ).toStrictEqual(at);
    expect(
      new NotificationLists(ws.state).nextReminder(at, 60 * Reminded.minute),
    ).toBeNull();
  });
});

describe("email addresses", () => {
  it("can be set and cleared", () => {
    const ws = Reminded.workspace();
    ws.run(new NotificationChanges(ws.context()).setEmail("mika@example.com"));
    expect(new AccountSettings(ws.state).email()).toBe("mika@example.com");
    ws.run(new NotificationChanges(ws.context()).setEmail(""));
    expect(new AccountSettings(ws.state).email()).toBeNull();
  });

  it.each([
    ["mika@example.com", true],
    ["mika+tasks@mail.example.com", true],
    ["mika", false],
    ["mika@example", false],
    ["mika@example.com, sam@example.com", false],
    ["Mika <mika@example.com>", false],
    ["mika(work)@example.com", false],
    ["team:mika@example.com", false],
  ])("judges %s", (text, valid) => {
    expect(NotificationChanges.isEmailAddress(text)).toBe(valid);
  });
});

describe("reminder settings", () => {
  it("can be set and changed", () => {
    const ws = Reminded.workspace();
    ws.run(new NotificationChanges(ws.context()).setAutoReminder("60"));
    ws.run(new NotificationChanges(ws.context()).setAutoReminder("0"));
    ws.run(new NotificationChanges(ws.context()).setTimeZone("Asia/Tokyo"));
    expect(new AccountSettings(ws.state).autoReminder()).toBe(0);
    expect(new AccountSettings(ws.state).timeZone().name).toBe("Asia/Tokyo");
  });
});

describe("news", () => {
  it("about a project hides while the project is in the trash", () => {
    const ws = Workspaces.team();
    const at = ws.now.toISOString();
    const value = {
      id: "n-shared",
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      event: "shared" as const,
      taskId: null,
      projectId: ws.projectId("Trip"),
      title: "Trip",
      at,
      readAt: null,
      snoozedUntil: null,
    };
    ws.run([{ id: at, type: "put", target: { kind: "notification", value } }]);
    expect(
      Reminded.titles(new NotificationLists(ws.state).shown()),
    ).toStrictEqual(["Trip"]);
    ws.run(new EntityActions(ws.context()).trash("project", value.projectId));
    expect(new NotificationLists(ws.state).shown()).toStrictEqual([]);
  });

  it("can be turned off and on by kind", () => {
    const ws = Workspaces.team();
    ws.run(
      new NotificationChanges(ws.context()).setNewsWanted("assigned", false),
    );
    ws.run(
      new NotificationChanges(ws.context()).setNewsWanted("completed", false),
    );
    ws.run(
      new NotificationChanges(ws.context()).setNewsWanted("assigned", true),
    );
    expect([...new AccountSettings(ws.state).mutedNews()]).toStrictEqual([
      "completed",
    ]);
  });
});
