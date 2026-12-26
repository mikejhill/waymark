/** @file Tests for the calendar feed: its secret link and the file it serves. */

import type { Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { CalendarWriter } from "../src/feed/index.ts";
import { Harness, Ids } from "./harness.ts";

/** Fills a calendar, and reads it. */
class Calendars {
  static readonly at = "2026-12-17T09:00:00.000Z";
  static readonly #base = {
    createdAt: Calendars.at,
    updatedAt: Calendars.at,
    deletedAt: null,
  };

  /** Add a task to the Inbox. */
  static addTask(h: Harness, changes: Partial<Task>): void {
    const state = h.workspace.state(h.store.users.ids()[0] ?? "");
    const value: Task = {
      ...Calendars.#base,
      id: "t1",
      title: "Call mom",
      description: "",
      projectId: WorkspaceStates.inboxOf(state)?.id ?? "",
      sectionId: null,
      parentId: null,
      order: "V",
      priority: 4,
      labels: [],
      due: { date: "2026-12-17", time: null, recurrence: null, text: "" },
      deadline: null,
      durationMinutes: null,
      uncompletable: false,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
      ...changes,
    };
    Calendars.#put(h, { kind: "task", value });
  }

  /** A signed-in owner in New York. */
  static async owner(): Promise<{ h: Harness; cookie: string }> {
    const h = Harness.open();
    const cookie = await h.signIn();
    Calendars.#put(h, {
      kind: "setting",
      value: { ...Calendars.#base, id: "timeZone", value: "America/New_York" },
    });
    return { h, cookie };
  }

  /** The calendar file's lines, unfolded. */
  static lines(h: Harness, publicUrl: string | null = null): string[] {
    const state = h.workspace.state(h.store.users.ids()[0] ?? "");
    return new CalendarWriter({ state, now: h.clock.now(), publicUrl })
      .write()
      .replaceAll("\r\n ", "")
      .split("\r\n");
  }

  /** The start of each event. */
  static starts(h: Harness): string[] {
    return Calendars.lines(h).filter((line) => line.startsWith("DTSTART"));
  }

  /** Apply one entity as the owner. */
  static #put(
    h: Harness,
    target: Extract<Command, { type: "put" }>["target"],
  ): void {
    const id = Ids.next();
    h.workspace.apply(h.store.users.ids()[0] ?? "", [
      { id, type: "put", target },
    ]);
  }
}

describe("the calendar file", () => {
  it("shows a timed task at its instant for its duration", async () => {
    const { h } = await Calendars.owner();
    Calendars.addTask(h, {
      due: { date: "2026-12-17", time: "17:00", recurrence: null, text: "" },
      durationMinutes: 45,
    });
    expect(Calendars.lines(h)).toStrictEqual(
      expect.arrayContaining([
        "UID:t1-20261217@waymark",
        "DTSTART:20261217T220000Z",
        "DTEND:20261217T224500Z",
        "SUMMARY:Call mom",
        "CATEGORIES:Inbox",
      ]),
    );
  });

  it("shows a task without a time as a whole day", async () => {
    const { h } = await Calendars.owner();
    Calendars.addTask(h, {});
    expect(Calendars.lines(h)).toStrictEqual(
      expect.arrayContaining([
        "DTSTART;VALUE=DATE:20261217",
        "DTEND;VALUE=DATE:20261218",
      ]),
    );
  });

  it("escapes text, links back, and folds long lines by bytes", async () => {
    const { h } = await Calendars.owner();
    Calendars.addTask(h, {
      title: `Eggs, milk; ${"é".repeat(60)}`,
      description: "One\nTwo",
    });
    const url = "https://tasks.example.com";
    expect(Calendars.lines(h, url)).toStrictEqual(
      expect.arrayContaining([
        `SUMMARY:Eggs\\, milk\\; ${"é".repeat(60)}`,
        "DESCRIPTION:One\\nTwo",
        `URL:${url}/?task=t1`,
      ]),
    );
    const state = h.workspace.state(h.store.users.ids()[0] ?? "");
    const longest = new CalendarWriter({
      state,
      now: h.clock.now(),
      publicUrl: url,
    })
      .write()
      .split("\r\n")
      .map((line) => Buffer.byteLength(line));
    expect(Math.max(...longest)).toBeLessThanOrEqual(75);
  });

  it("writes out a weekly repeat, without the weeks already missed", async () => {
    const { h } = await Calendars.owner();
    const recurrence = {
      basis: "schedule" as const,
      frequency: "week" as const,
      interval: 1,
      weekdays: [],
      monthDays: [],
      nthWeekday: null,
      month: null,
      anchor: "2026-12-03",
      until: "2026-12-31",
    };
    Calendars.addTask(h, {
      due: { date: "2026-12-03", time: null, recurrence, text: "" },
    });
    expect(Calendars.starts(h)).toStrictEqual([
      "DTSTART;VALUE=DATE:20261203",
      "DTSTART;VALUE=DATE:20261224",
      "DTSTART;VALUE=DATE:20261231",
    ]);
    Calendars.addTask(h, {
      id: "t2",
      due: {
        date: "2026-12-18",
        time: null,
        recurrence: { ...recurrence, basis: "completion" },
        text: "",
      },
    });
    expect(Calendars.starts(h)).toHaveLength(4);
  });

  it("leaves out completed and undated tasks", async () => {
    const { h } = await Calendars.owner();
    Calendars.addTask(h, { completedAt: Calendars.at });
    Calendars.addTask(h, { id: "t2", due: null });
    expect(Calendars.starts(h)).toStrictEqual([]);
  });
});

describe("the feed link", () => {
  it("needs sign-in to make, and only its secret to read", async () => {
    const { h, cookie } = await Calendars.owner();
    Calendars.addTask(h, {});
    expect((await h.send("GET", "/api/feed")).status).toBe(401);
    expect((await h.send("POST", "/api/feed", {})).status).toBe(401);
    const made = await h.send("POST", "/api/feed", {}, cookie);
    const { path } = await Harness.json<{ path: string }>(made);
    expect(path).toMatch(/^\/feeds\/[\w-]{43}\.ics$/);
    const feed = await h.app.request(path);
    expect(feed.headers.get("content-type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(await feed.text()).toContain("SUMMARY:Call mom");
  });

  it("stops working when it is replaced or turned off", async () => {
    const { h, cookie } = await Calendars.owner();
    const make = async (): Promise<string> => {
      const response = await h.send("POST", "/api/feed", {}, cookie);
      return (await Harness.json<{ path: string }>(response)).path;
    };
    const status = async (path: string): Promise<number> =>
      (await h.app.request(path)).status;
    const first = await make();
    const second = await make();
    expect(await status(first)).toBe(404);
    expect(await status(second)).toBe(200);
    expect(
      await (await h.send("GET", "/api/feed", undefined, cookie)).json(),
    ).toStrictEqual({ active: true });
    await h.send("POST", "/api/feed/remove", {}, cookie);
    expect(await status(second)).toBe(404);
    expect(await status("/feeds/nonsense")).toBe(404);
  });
});
