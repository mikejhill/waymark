/** @file Tests for reading, snoozing, and scheduling around notifications. */

import { AccountSettings } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  isEmailAddress,
  markRead,
  nextReminder,
  setAutoReminder,
  setDailyPlan,
  setEmail,
  setNewsWanted,
  setTimeZone,
  shownNotifications,
  snooze,
  snoozeUntil,
  EntityActions,
  unreadNotifications,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, team, Workspace } from "./workspace-fixtures.ts";

const MINUTE = 60_000;

/** A workspace with two tasks and a notification about each, in UTC. */
function workspace(): Workspace {
  const ws = new Workspace();
  ws.run(setTimeZone(ws.context(), "UTC"));
  for (const [title, at] of [
    ["Early", "2026-12-17T08:00:00.000Z"],
    ["Late", "2026-12-17T09:00:00.000Z"],
  ] as const) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(title), NO_DEFAULTS));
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
    ws.run([{ id: at, type: "put", target: { kind: "notification", value } }]);
  }
  return ws;
}

/** Titles of the notifications. */
function titles(list: readonly { readonly title: string }[]): string[] {
  return list.map((notification) => notification.title);
}

describe("notification list", () => {
  it("shows the newest first", () => {
    expect(titles(shownNotifications(workspace().state))).toStrictEqual([
      "Late",
      "Early",
    ]);
  });

  it("keeps read notifications but stops counting them", () => {
    const ws = workspace();
    ws.run(markRead(ws.context(), unreadNotifications(ws.state).slice(0, 1)));
    expect(titles(unreadNotifications(ws.state))).toStrictEqual(["Early"]);
    expect(shownNotifications(ws.state)).toHaveLength(2);
    expect(markRead(ws.context(), shownNotifications(ws.state))).toHaveLength(
      1,
    );
  });

  it("hides a snoozed notification and those of tasks in the trash", () => {
    const ws = workspace();
    const [late] = shownNotifications(ws.state);
    if (late !== undefined) {
      const until = new Date(ws.now.getTime() + MINUTE);
      ws.run(snooze(ws.context(), late, until));
    }
    expect(titles(shownNotifications(ws.state))).toStrictEqual(["Early"]);
    ws.run(new EntityActions(ws.context()).trash("task", ws.task("Early").id));
    expect(shownNotifications(ws.state)).toStrictEqual([]);
  });
});

describe("snooze phrases", () => {
  it.each([
    ["10m", 10],
    ["2h", 120],
  ])("counts %s from now", (phrase, minutes) => {
    const ws = workspace();
    expect(snoozeUntil(ws.state, ws.now, phrase)?.getTime()).toBe(
      ws.now.getTime() + minutes * MINUTE,
    );
  });

  it("reads a date and time in the account's time zone", () => {
    const ws = workspace();
    const until = snoozeUntil(ws.state, ws.now, "jan 5 2027 at 9am");
    expect(until?.toISOString()).toBe("2027-01-05T09:00:00.000Z");
  });

  it.each(["", "later", "0m", "jan 5 2020 at 9am", "10m please"])(
    "rejects %j",
    (phrase) => {
      const ws = workspace();
      expect(snoozeUntil(ws.state, ws.now, phrase)).toBeNull();
    },
  );
});

describe("the next reminder", () => {
  const now = new Date("2026-12-18T08:29:30.000Z");

  it("is the earliest one in the window", () => {
    const ws = workspace();
    for (const line of ["One !jan 5 2027 at 9am", "Two dec 18 2026 at 9am"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    expect(nextReminder(ws.state, now, MINUTE)?.toISOString()).toBe(
      "2026-12-18T08:30:00.000Z",
    );
    ws.run(setAutoReminder(ws.context(), "off"));
    expect(nextReminder(ws.state, now, MINUTE)).toBeNull();
  });

  it("includes the end of a snooze", () => {
    const ws = workspace();
    const [late] = shownNotifications(ws.state);
    const until = new Date(now.getTime() + 10_000);
    if (late !== undefined) {
      ws.run(snooze(ws.context(), late, until));
    }
    expect(nextReminder(ws.state, now, MINUTE)).toStrictEqual(until);
  });
});

describe("the daily plan", () => {
  it("counts as the next reminder until it arrives", () => {
    const ws = workspace();
    ws.run(setDailyPlan(ws.context(), "10:00"));
    const before = new Date("2026-12-17T09:30:00.000Z");
    const at = new Date("2026-12-17T10:00:00.000Z");
    expect(nextReminder(ws.state, before, 60 * MINUTE)).toStrictEqual(at);
    expect(nextReminder(ws.state, at, 60 * MINUTE)).toBeNull();
  });
});

describe("email addresses", () => {
  it("can be set and cleared", () => {
    const ws = workspace();
    ws.run(setEmail(ws.context(), "mika@example.com"));
    expect(new AccountSettings(ws.state).email()).toBe("mika@example.com");
    ws.run(setEmail(ws.context(), ""));
    expect(new AccountSettings(ws.state).email()).toBeNull();
  });

  it.each([
    ["mika@example.com", true],
    ["mika+tasks@mail.example.com", true],
    ["mika", false],
    ["mika@example", false],
    ["mika@example.com, sam@example.com", false],
    ["Mika <mika@example.com>", false],
  ])("judges %s", (text, valid) => {
    expect(isEmailAddress(text)).toBe(valid);
  });
});

describe("reminder settings", () => {
  it("can be set and changed", () => {
    const ws = workspace();
    ws.run(setAutoReminder(ws.context(), "60"));
    ws.run(setAutoReminder(ws.context(), "0"));
    ws.run(setTimeZone(ws.context(), "Asia/Tokyo"));
    expect(new AccountSettings(ws.state).autoReminder()).toBe(0);
    expect(new AccountSettings(ws.state).timeZone().name).toBe("Asia/Tokyo");
  });
});

describe("news", () => {
  it("about a project hides while the project is in the trash", () => {
    const ws = team();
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
    expect(titles(shownNotifications(ws.state))).toStrictEqual(["Trip"]);
    ws.run(new EntityActions(ws.context()).trash("project", value.projectId));
    expect(shownNotifications(ws.state)).toStrictEqual([]);
  });

  it("can be turned off and on by kind", () => {
    const ws = team();
    ws.run(setNewsWanted(ws.context(), "assigned", false));
    ws.run(setNewsWanted(ws.context(), "completed", false));
    ws.run(setNewsWanted(ws.context(), "assigned", true));
    expect([...new AccountSettings(ws.state).mutedNews()]).toStrictEqual([
      "completed",
    ]);
  });
});
