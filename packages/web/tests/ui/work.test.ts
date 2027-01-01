/** @file Tests for what menus, swipes, notifications, and suggestions do. */

import assert from "node:assert/strict";

import { NameSuggestions, type Suggestions } from "@waymark/core";
import type { Command } from "@waymark/sync";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { SyncEngine } from "../../src/sync/index.ts";
import { CommandRunner } from "../../src/ui/command-runner.ts";
import { DeviceTime } from "../../src/ui/device-time.ts";
import { Downloads } from "../../src/ui/downloads.ts";
import { MenuTargets } from "../../src/ui/menu-targets.ts";
import { NotificationWork } from "../../src/ui/notification-work.ts";
import { Offers, type SuggestingLine } from "../../src/ui/offers.ts";
import { RowSwipes } from "../../src/ui/row-swipes.ts";
import { ScreenStops } from "../../src/ui/screen-stops.ts";
import { ShownView } from "../../src/ui/shown-view.ts";
import { TaskEntries } from "../../src/ui/task-entries.ts";
import {
  FocusActions,
  ViewResolver,
  ReadingContexts,
  TaskActions,
} from "../../src/workspace/index.ts";
import { FakeServer, ManualTimers, MemoryStorage, TestIds } from "../fakes.ts";
import { ReactEvents } from "./react-events.ts";
import { Screen } from "./screen.ts";

describe("MenuTargets", () => {
  /** What a menu asked for on the element with an id is for. */
  const at = (id: string): ReturnType<typeof MenuTargets.targetAt> =>
    MenuTargets.targetAt(document.getElementById(id));

  beforeEach(() => {
    document.body.innerHTML = `
      <li data-task-id="t"><b id="task"></b><input id="field"></li>
      <h2 data-section="s"><b id="section"></b></h2>
      <li class="place-row" data-label="l1"><a href="#/label/home"></a><b id="label"></b></li>
      <li class="place-row"><a href="#/project/p"></a><b id="project"></b></li>
      <div class="context-menu"><b id="item"></b><input id="in-menu"></div>
      <p id="none"></p>`;
  });

  it("finds a task, a section, or a place", () => {
    expect(at("task")).toStrictEqual({ kind: "task", id: "t" });
    expect(at("section")).toStrictEqual({ kind: "section", id: "s" });
    expect(at("project")).toStrictEqual({
      kind: "place",
      viewRef: { kind: "project", id: "p" },
      labelId: undefined,
    });
    expect(at("label")).toMatchObject({ labelId: "l1" });
  });

  it("leaves fields and everything else to the browser", () => {
    expect([at("field"), at("none")]).toStrictEqual([null, null]);
    expect(MenuTargets.isOnMenu(document.getElementById("item"))).toBe(true);
    expect(MenuTargets.isOnMenu(document.getElementById("in-menu"))).toBe(
      false,
    );
  });

  it("opens at the pointer, or under what has the focus", () => {
    const task = document.getElementById("task");
    assert.ok(task !== null);
    ReactEvents.place(task, 30, 10);
    const points: { x: number; y: number }[] = [];
    task.addEventListener("contextmenu", (event) => {
      points.push(MenuTargets.pointOf(event));
    });
    task.dispatchEvent(new MouseEvent("contextmenu"));
    task.dispatchEvent(
      new MouseEvent("contextmenu", { clientX: 7, clientY: 8 }),
    );
    expect(points).toStrictEqual([
      { x: 10, y: 50 },
      { x: 7, y: 8 },
    ]);
  });

  it("has something to offer only for what is still there", () => {
    const { ws } = Screen.inbox(["One"], ["Jibs"]);
    const [sectionId = ""] = [...ws.state.section.keys()];
    const has = (
      target: Parameters<typeof MenuTargets.hasItems>[1]["target"],
    ): boolean => MenuTargets.hasItems(ws.state, { target, x: 0, y: 0 });
    expect(has({ kind: "task", id: ws.task("One").id })).toBe(true);
    expect(has({ kind: "task", id: "gone" })).toBe(false);
    expect(has({ kind: "section", id: sectionId })).toBe(true);
    const place = { kind: "place", labelId: undefined } as const;
    expect(has({ ...place, viewRef: { kind: "builtin", id: "inbox" } })).toBe(
      true,
    );
    expect(has({ ...place, viewRef: { kind: "query", query: "p1" } })).toBe(
      false,
    );
    expect(
      MenuTargets.moreOf(ws.state, {
        ...place,
        viewRef: { kind: "project", id: "gone" },
      }).project,
    ).toBeNull();
  });
});

describe("RowSwipes", () => {
  it("does nothing where it would make no sense", () => {
    const task = Screen.inbox(["One"]).ws.task("One");
    const row = { task, trashed: false };
    expect(RowSwipes.actionFor(row, "complete")).toBe("complete");
    expect(RowSwipes.actionFor({ ...row, trashed: true }, "delete")).toBe(
      "none",
    );
    const note = { ...row, task: { ...task, uncompletable: true } };
    expect(RowSwipes.actionFor(note, "complete")).toBe("none");
    const done = { ...row, task: { ...task, completedAt: task.createdAt } };
    expect(RowSwipes.actionFor(done, "focus")).toBe("none");
    expect(RowSwipes.actionFor({ ...row, selectable: false }, "select")).toBe(
      "none",
    );
  });

  it("says what it will do", () => {
    const task = Screen.inbox(["One"]).ws.task("One");
    expect(RowSwipes.nameOf(task, "complete")).toBe("Complete");
    expect(
      RowSwipes.nameOf({ ...task, completedAt: task.createdAt }, "complete"),
    ).toBe("Reopen");
  });

  it("completes, schedules, selects, and deletes", () => {
    const screen = Screen.inbox(["One"]);
    const one = screen.ws.task("One");
    const run = (action: Parameters<typeof RowSwipes.run>[2]): void => {
      RowSwipes.run(screen.controller, screen.ws.task("One"), action);
    };
    run("none");
    run("schedule");
    // Beside the row, and without opening the task.
    expect([screen.openId, screen.focused]).toStrictEqual([
      null,
      "first choice",
    ]);
    run("focus");
    run("select");
    expect([...screen.marks]).toStrictEqual([one.id]);
    run("complete");
    run("complete");
    run("delete");
    expect(screen.said).toStrictEqual([
      "Added 1 task to today’s focus",
      "Completed task",
      "Reopened task",
      "Deleted task",
    ]);
  });

  it("is for fingers", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(RowSwipes.isMouse()).toBe(true);
  });
});

describe("NotificationWork", () => {
  const news = {
    id: "n",
    createdAt: "2026-12-17T08:00:00.000Z",
    updatedAt: "2026-12-17T08:00:00.000Z",
    deletedAt: null,
    taskId: null,
    title: "News",
    at: "2026-12-17T08:00:00.000Z",
    readAt: null,
    snoozedUntil: null,
  };

  /** A screen whose workspace has the notification. */
  const told = (): Screen => {
    const screen = Screen.inbox(["One"]);
    screen.ws.run([
      { id: "c", type: "put", target: { kind: "notification", value: news } },
    ]);
    return screen;
  };

  it("snoozes until a time to come, and says when", () => {
    const screen = told();
    const work = new NotificationWork(screen.controller);
    work.snooze(news, "nonsense");
    work.snooze(news, "10m");
    expect(screen.said).toStrictEqual([
      '"nonsense" is not a time in the future. Try 10m or 9am.',
      expect.stringMatching(/^Snoozed until /u),
    ]);
    expect(screen.ws.state.notification.get("n")?.snoozedUntil).not.toBeNull();
    expect(NotificationWork.keyOf(news)).toBe(`n:${news.at}`);
  });

  it("opens what it is about, and marks it as read", () => {
    const screen = told();
    const work = new NotificationWork(screen.controller);
    work.open(news);
    work.open({ ...news, projectId: "p" });
    work.open({ ...news, teamId: "m" });
    expect(screen.navigated).toStrictEqual([
      { kind: "builtin", id: "today" },
      { kind: "project", id: "p" },
      { kind: "team", id: "m" },
    ]);
    const { id } = screen.ws.task("One");
    work.open({ ...news, taskId: id });
    expect(screen.openId).toBe(id);
    expect(screen.ws.state.notification.get("n")?.readAt).not.toBeNull();
  });
});

describe("Offers", () => {
  let screen: Screen;

  /** A line being typed. */
  const typed = (text: string, fixedPlace = false): SuggestingLine => ({
    text,
    context: new ReadingContexts(screen.ws.state).forLine(screen.ws.now),
    onEdit: vi.fn(),
    root: { current: null },
    fixedPlace,
    projectId: undefined,
    atHand: undefined,
  });

  /** What is offered at the end of a line. */
  const offered = (text: string, fixedPlace = false): Suggestions | null =>
    Offers.of(typed(text, fixedPlace), text.length, screen.ws.state);

  beforeEach(() => {
    screen = Screen.inbox([], ["Jibs"]);
  });

  it("offers names, and a new one last", () => {
    const names = Offers.choicesOf(offered("Sweep /ji"));
    expect(names).toStrictEqual([
      { name: "Jibs", isNew: false },
      { name: "ji", isNew: true },
    ]);
    expect(Offers.choicesOf(null)).toStrictEqual([]);
    expect(Offers.of(typed("Sweep /"), null, screen.ws.state)).toBeNull();
  });

  it("offers no other place to a sub-task", () => {
    expect(offered("Sweep #In", true)).toBeNull();
    expect(offered("Sweep @ho", true)).not.toBeNull();
  });

  it("offers a new section only where the reader may make one", () => {
    const line = { ...typed("Sweep /new"), projectId: "gone" };
    const found = offered("Sweep /new");
    assert.ok(found !== null);
    vi.spyOn(NameSuggestions, "at").mockReturnValue(found);
    const { state } = screen.ws;
    const inbox = state.project.get(screen.ws.projectId("Inbox"));
    assert.ok(inbox !== undefined);
    const archived = {
      ...state,
      project: new Map([
        [inbox.id, inbox],
        [
          "gone",
          { ...inbox, id: "gone", isInbox: false, archivedAt: inbox.createdAt },
        ],
      ]),
    };
    expect(Offers.of(typed("Sweep /new"), 10, state)?.create).toBe("new");
    expect(Offers.of(line, 10, archived)).toBeNull();
  });

  it("goes around the ends", () => {
    expect(Offers.rowAfter("ArrowDown", 2, 3)).toBe(0);
    expect(Offers.rowAfter("ArrowUp", 0, 3)).toBe(2);
    expect(Offers.rowAfter("ArrowUp", -1, 3)).toBe(2);
  });

  it("makes the project or section that was picked", () => {
    const { controller, ws } = screen;
    const make = (
      kind: Parameters<typeof Offers.make>[2],
      name: string,
    ): boolean => Offers.make(controller, typed("Sweep"), kind, name);
    expect([
      make("project", "Boat"),
      make("section", "Spare"),
      make("label", "home"),
    ]).toStrictEqual([true, true, true]);
    expect(ws.projectId("Boat")).not.toBe("");
    expect(screen.said).toStrictEqual([
      "Added project Boat",
      "Added section Spare",
    ]);
  });
});

describe("ScreenStops", () => {
  it.each(["list", "day", "week"] as const)(
    "has each task once in a %s",
    (layout) => {
      const screen = Screen.inbox(["One today", "Two", "Three yesterday"]);
      const { ws, view, viewRef } = screen;
      const stops = ScreenStops.of({
        view,
        viewRef,
        layout,
        state: ws.state,
        now: ws.now,
        anchor: new ReadingContexts(ws.state).localDate(ws.now),
      });
      const titles = stops.flatMap((stop) =>
        stop.kind === "task" ? [stop.task.title] : [],
      );
      expect(titles.toSorted()).toStrictEqual(["One", "Three", "Two"]);
    },
  );
});

describe("the calendar of Today", () => {
  it("has the focus and the deadlines beside it for the keys too", () => {
    const { ws } = Screen.inbox([
      "Now today",
      "Taxes dec 30 2026 {today}",
      "Idea",
    ]);
    ws.run(new FocusActions(ws.context()).set([ws.task("Idea")], true));
    const viewRef = { kind: "builtin", id: "today" } as const;
    const stops = ScreenStops.of({
      view: new ViewResolver(ws.state).resolve(viewRef, ws.now),
      viewRef,
      layout: "day",
      state: ws.state,
      now: ws.now,
      anchor: new ReadingContexts(ws.state).localDate(ws.now),
    });
    expect(
      stops.flatMap((stop) => (stop.kind === "task" ? [stop.task.title] : [])),
    ).toStrictEqual(["Idea", "Taxes", "Now"]);
  });
});

describe("ShownView", () => {
  it("leaves a view that is gone, when it is on screen", () => {
    const { controller, navigated } = Screen.inbox([]);
    window.location.hash = "#/project/p";
    ShownView.leave(controller, { kind: "project", id: "other" });
    expect(navigated).toStrictEqual([]);
    ShownView.leave(controller, { kind: "project", id: "p" });
    expect(navigated).toStrictEqual([{ kind: "builtin", id: "inbox" }]);
  });
});

describe("TaskEntries", () => {
  it("gives an open task an entry of its own, once", () => {
    expect([TaskEntries.isNew(), TaskEntries.current()]).toStrictEqual([
      true,
      null,
    ]);
    const { length } = window.history;
    TaskEntries.keep({ taskId: "a", opening: 1 });
    expect(TaskEntries.current()).toStrictEqual({ taskId: "a", opening: 1 });
    TaskEntries.keep({ taskId: "b", opening: 1 });
    TaskEntries.keep({ taskId: "b", opening: 1 });
    expect(TaskEntries.current()?.taskId).toBe("b");
    expect(window.history.length).toBe(length + 1);
    window.history.replaceState({ other: 1 }, "");
    expect(TaskEntries.current()).toBeNull();
  });

  it("reads the task in the address, or in a message", () => {
    window.history.replaceState(null, "", "/?task=t");
    expect(TaskEntries.fromAddress()).toBe("t");
    expect(TaskEntries.inMessage({ openTask: "t" })).toBe("t");
    expect(TaskEntries.inMessage({ openTask: 5 })).toBeNull();
    expect(TaskEntries.inMessage("t")).toBeNull();
  });
});

/** A runner, and what it works with. */
interface Begun {
  readonly engine: SyncEngine;
  readonly toasts: { readonly notify: Mock; readonly withdrawOffer: Mock };
  readonly leave: Mock;
  readonly runner: CommandRunner;
  readonly add: readonly Command[];
}

describe("CommandRunner", () => {
  /** A runner on a synced workspace, and what it says. */
  const begin = async (): Promise<Begun> => {
    const engine = new SyncEngine({
      userId: "u",
      server: new FakeServer(),
      storage: new MemoryStorage(),
      timers: new ManualTimers(),
      newId: TestIds.from(),
    });
    await engine.start();
    const toasts = { notify: vi.fn(), withdrawOffer: vi.fn() };
    const leave = vi.fn();
    const stopLeaving = vi.fn();
    const runner = new CommandRunner({ engine, toasts, leave, stopLeaving });
    const { ws } = Screen.inbox(["One"]);
    const add = [...ws.state.task.values()].map((value) => ({
      id: "c1",
      type: "put" as const,
      target: { kind: "task" as const, value },
    }));
    return { engine, toasts, leave, runner, add };
  };

  it("says what was done, undoes it, and does it again", async () => {
    const { engine, toasts, leave, runner, add } = await begin();
    expect(runner.run(add, "Added task")).toBe(true);
    expect(engine.state.task.size).toBe(1);
    expect(leave).toHaveBeenCalledOnce();
    runner.take("undo");
    runner.take("undo");
    runner.take("redo");
    runner.take("redo");
    expect(toasts.notify.mock.calls).toStrictEqual([
      ["Added task", "undo"],
      ["Undid: Added task", "redo"],
      ["Nothing to undo."],
      ["Redid: Added task", "undo"],
      ["Nothing to redo."],
    ]);
  });

  it("offers no undo for what is not announced, or is nothing", async () => {
    const { toasts, runner, add } = await begin();
    expect(runner.run([], "Nothing")).toBe(true);
    runner.run(add, "Added task", { silent: true });
    expect(toasts.notify).not.toHaveBeenCalled();
    expect(toasts.withdrawOffer).toHaveBeenCalledOnce();
  });

  it("says why something could not be done, or undone", async () => {
    const { engine, toasts, runner, add } = await begin();
    runner.run(add, "Added task");
    const [task] = engine.state.task.values();
    assert.ok(task !== undefined);
    const context = {
      state: engine.state,
      now: new Date(),
      newId: TestIds.from("x"),
    };
    engine.dispatch(new TaskActions(context).toggleComplete(task), null);
    vi.spyOn(engine, "undo").mockReturnValue({
      kind: "failed",
      label: "Added task",
      reason: "it has changed since",
    });
    runner.take("undo");
    expect(toasts.notify).toHaveBeenLastCalledWith(
      `Couldn't undo "Added task": it has changed since`,
    );
    engine.stop();
    expect(runner.run(add, "Added task")).toBe(false);
    expect(toasts.notify).toHaveBeenLastCalledWith(
      "Not saved: you are signing out",
    );
  });
});

describe("Downloads", () => {
  it.each([
    ["Trip:May/June.md", "Trip May June.md"],
    ["???", "list"],
  ])("saves %s as %s", (name, saved) => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    Downloads.text(name, "text/markdown", "x");
    expect(names).toStrictEqual([saved]);
    expect(revoke).toHaveBeenCalledWith("blob:x");
  });
});

describe("DeviceTime", () => {
  it("names a zone", () => {
    expect(DeviceTime.zone()).not.toBe("");
  });
});
