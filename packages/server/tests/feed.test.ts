/** @file Tests for the calendar feed: its secret link and the file it serves. */

import type { Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { writeCalendar } from "../src/feed/index.ts";
import { harness, send, signedIn, type Harness } from "./harness.ts";

const AT = "2026-12-17T09:00:00.000Z";
const BASE = { createdAt: AT, updatedAt: AT, deletedAt: null };

let counter = 0;

/** Apply one entity as the owner. */
function put(
  h: Harness,
  target: Extract<Command, { type: "put" }>["target"],
): void {
  const id = `f${String(++counter)}`;
  h.workspace.apply(h.store.userIds()[0] ?? "", [{ id, type: "put", target }]);
}

/** Add a task to the Inbox. */
function addTask(h: Harness, changes: Partial<Task>): void {
  const state = h.workspace.state(h.store.userIds()[0] ?? "");
  const value: Task = {
    ...BASE,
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
  put(h, { kind: "task", value });
}

/** A signed-in owner in New York. */
async function owner(): Promise<{ h: Harness; cookie: string }> {
  const h = harness();
  const cookie = await signedIn(h);
  put(h, {
    kind: "setting",
    value: { ...BASE, id: "timeZone", value: "America/New_York" },
  });
  return { h, cookie };
}

/** The calendar file's lines, unfolded. */
function lines(h: Harness, publicUrl: string | null = null): string[] {
  const state = h.workspace.state(h.store.userIds()[0] ?? "");
  return writeCalendar(state, h.clock.now(), publicUrl)
    .replaceAll("\r\n ", "")
    .split("\r\n");
}

/** The start of each event. */
function starts(h: Harness): string[] {
  return lines(h).filter((line) => line.startsWith("DTSTART"));
}

describe("the calendar file", () => {
  it("shows a timed task at its instant for its duration", async () => {
    const { h } = await owner();
    addTask(h, {
      due: { date: "2026-12-17", time: "17:00", recurrence: null, text: "" },
      durationMinutes: 45,
    });
    expect(lines(h)).toStrictEqual(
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
    const { h } = await owner();
    addTask(h, {});
    expect(lines(h)).toStrictEqual(
      expect.arrayContaining([
        "DTSTART;VALUE=DATE:20261217",
        "DTEND;VALUE=DATE:20261218",
      ]),
    );
  });

  it("escapes text, links back, and folds long lines by bytes", async () => {
    const { h } = await owner();
    addTask(h, {
      title: `Eggs, milk; ${"é".repeat(60)}`,
      description: "One\nTwo",
    });
    const url = "https://tasks.example.com";
    expect(lines(h, url)).toStrictEqual(
      expect.arrayContaining([
        `SUMMARY:Eggs\\, milk\\; ${"é".repeat(60)}`,
        "DESCRIPTION:One\\nTwo",
        `URL:${url}/?task=t1`,
      ]),
    );
    const state = h.workspace.state(h.store.userIds()[0] ?? "");
    const longest = writeCalendar(state, h.clock.now(), url)
      .split("\r\n")
      .map((line) => Buffer.byteLength(line));
    expect(Math.max(...longest)).toBeLessThanOrEqual(75);
  });

  it("writes out a weekly repeat, without the weeks already missed", async () => {
    const { h } = await owner();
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
    addTask(h, {
      due: { date: "2026-12-03", time: null, recurrence, text: "" },
    });
    expect(starts(h)).toStrictEqual([
      "DTSTART;VALUE=DATE:20261203",
      "DTSTART;VALUE=DATE:20261224",
      "DTSTART;VALUE=DATE:20261231",
    ]);
    addTask(h, {
      id: "t2",
      due: {
        date: "2026-12-18",
        time: null,
        recurrence: { ...recurrence, basis: "completion" },
        text: "",
      },
    });
    expect(starts(h)).toHaveLength(4);
  });

  it("leaves out completed and undated tasks", async () => {
    const { h } = await owner();
    addTask(h, { completedAt: AT });
    addTask(h, { id: "t2", due: null });
    expect(starts(h)).toStrictEqual([]);
  });
});

describe("the feed link", () => {
  it("needs sign-in to make, and only its secret to read", async () => {
    const { h, cookie } = await owner();
    addTask(h, {});
    expect((await send(h, "GET", "/api/feed")).status).toBe(401);
    expect((await send(h, "POST", "/api/feed", {})).status).toBe(401);
    const made = await send(h, "POST", "/api/feed", {}, cookie);
    const { path } = (await made.json()) as { path: string };
    expect(path).toMatch(/^\/feeds\/[\w-]{43}\.ics$/);
    const feed = await h.app.request(path);
    expect(feed.headers.get("content-type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(await feed.text()).toContain("SUMMARY:Call mom");
  });

  it("stops working when it is replaced or turned off", async () => {
    const { h, cookie } = await owner();
    const make = async (): Promise<string> => {
      const response = await send(h, "POST", "/api/feed", {}, cookie);
      return ((await response.json()) as { path: string }).path;
    };
    const status = async (path: string): Promise<number> =>
      (await h.app.request(path)).status;
    const first = await make();
    const second = await make();
    expect(await status(first)).toBe(404);
    expect(await status(second)).toBe(200);
    expect(
      await (await send(h, "GET", "/api/feed", undefined, cookie)).json(),
    ).toStrictEqual({ active: true });
    await send(h, "POST", "/api/feed/remove", {}, cookie);
    expect(await status(second)).toBe(404);
    expect(await status("/feeds/nonsense")).toBe(404);
  });
});
