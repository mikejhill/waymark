/** @file Tests for the local-first sync engine: instant apply, queueing, retry, undo, and recovery (P3, P4). */

import assert from "node:assert/strict";

import { TaskLineParser } from "@waymark/core";
import type { Command } from "@waymark/sync";
import { describe, expect, it, vi } from "vitest";

import {
  ServerError,
  SyncEngine,
  type EngineOptions,
} from "../src/sync/index.ts";
import {
  ProjectActions,
  TaskLineActions,
  ReadingContexts,
  type AddDefaults,
} from "../src/workspace/index.ts";
import {
  AT,
  FakeServer,
  TestIds,
  ManualTimers,
  MemoryStorage,
  NOW,
} from "./fakes.ts";

/** Makes an engine with a server in memory, and reads it. */
class Engines {
  static readonly defaults: AddDefaults = {
    projectId: null,
    sectionId: null,
    due: null,
    labels: [],
  };

  /** An engine wired to fakes. */
  static setup(overrides: Partial<EngineOptions> = {}): {
    engine: SyncEngine;
    server: FakeServer;
    storage: MemoryStorage;
    timers: ManualTimers;
  } {
    const server = new FakeServer();
    const storage = new MemoryStorage();
    const timers = new ManualTimers();
    const engine = new SyncEngine({
      userId: "u1",
      server,
      storage,
      timers,
      newId: TestIds.from("c"),
      ...overrides,
    });
    return { engine, server, storage, timers };
  }

  /** Commands adding a task from a line, against the engine's current state. */
  static add(
    engine: SyncEngine,
    line: string,
    defaults: AddDefaults = Engines.defaults,
  ): Command[] {
    const ids = TestIds.from(`${line.replace(/\W/g, "")}-`);
    const context = { state: engine.state, now: NOW, newId: ids };
    return new TaskLineActions(context).add(
      TaskLineParser.parse(
        line,
        new ReadingContexts(engine.state).forLine(NOW),
      ),
      defaults,
    );
  }

  /** Titles of the live tasks in a state. */
  static titles(engine: SyncEngine): string[] {
    return [...engine.state.task.values()]
      .filter((task) => task.deletedAt === null)
      .map((task) => task.title);
  }
}

describe("SyncEngine", () => {
  it("loads the server workspace on start", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    expect(engine.loaded).toBe(true);
    expect(engine.status.state).toBe("synced");
    expect(engine.state.project.get("inbox")?.name).toBe("Inbox");
  });

  it("shows a dispatched task before the server has it", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    expect(
      engine.dispatch(Engines.add(engine, "Buy milk"), "Added task"),
    ).toStrictEqual({
      ok: true,
    });
    expect(Engines.titles(engine)).toStrictEqual(["Buy milk"]);
    expect(engine.status).toMatchObject({ state: "queued", queued: 1 });
    expect(server.received).toHaveLength(0);
  });

  it("sends queued commands and settles on the server's state", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Buy milk"), null);
    await engine.sync();
    expect(server.received).toHaveLength(1);
    expect(engine.status).toMatchObject({ state: "synced", queued: 0 });
    expect(Engines.titles(engine)).toStrictEqual(["Buy milk"]);
  });

  it("schedules a sync right after a dispatch", async () => {
    const { engine, timers, server } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Buy milk"), null);
    expect(timers.delays()).toStrictEqual([0]);
    timers.runAll();
    await engine.sync();
    expect(server.received).toHaveLength(1);
  });

  it("keeps working offline and retries with growing delays", async () => {
    const { engine, server, timers } = Engines.setup();
    await engine.start();
    server.offline = true;
    engine.dispatch(Engines.add(engine, "Call mom"), null);
    timers.scheduled.clear();
    await engine.sync();
    expect(engine.status.state).toBe("offline");
    expect(engine.status.message).toContain("saved on this device");
    expect(timers.delays()).toStrictEqual([1_000]);
    await engine.sync();
    expect(timers.delays()).toStrictEqual([2_000]);
    server.offline = false;
    await engine.sync();
    expect(engine.status.state).toBe("synced");
    expect(
      [...server.state.task.values()].map((task) => task.title),
    ).toStrictEqual(["Call mom"]);
  });

  it("bears a few misses before it says so, and any number while nobody looks", async () => {
    let patience = Number.POSITIVE_INFINITY;
    const { engine: patient, server } = Engines.setup({
      patience: () => patience,
    });
    await patient.start();
    server.failure = new ServerError(503, "error", "Restarting");
    await patient.sync();
    await patient.sync();
    expect(patient.status.state).toBe("syncing");
    patience = 1;
    await patient.sync();
    expect(patient.status.state).toBe("syncing");
    await patient.sync();
    expect(patient.status.state).toBe("offline");
    server.failure = null;
    await patient.sync();
    expect(patient.status.state).toBe("synced");
  });

  it("starts to count misses afresh once someone is back", async () => {
    const { engine, server } = Engines.setup({ patience: () => 2 });
    await engine.start();
    server.offline = true;
    await engine.sync();
    await engine.sync();
    await engine.resume();
    await engine.resume();
    expect(engine.status.state).toBe("syncing");
  });

  it("says nothing of a first miss that nobody looks at", async () => {
    const { engine, server } = Engines.setup({
      patience: () => Number.POSITIVE_INFINITY,
    });
    server.offline = true;
    await engine.start();
    expect(engine.status.state).toBe("syncing");
  });

  it("says at once when a change is kept neither here nor there", async () => {
    const { engine, server, storage } = Engines.setup({ patience: () => 9 });
    await engine.start();
    server.offline = true;
    storage.full = true;
    engine.dispatch(Engines.add(engine, "Call mom"), null);
    await engine.sync();
    expect(engine.status).toMatchObject({ state: "offline", kept: "no" });
    // Also while it tries again, and with more to keep.
    engine.dispatch(Engines.add(engine, "Call dad"), null);
    expect(engine.status).toMatchObject({ state: "offline", queued: 2 });
    const again = engine.sync();
    expect(engine.status.state).toBe("offline");
    await again;
    // And after an answer that was no help.
    server.offline = false;
    server.failure = new Error("Disk full");
    await engine.sync();
    expect(engine.status).toMatchObject({ state: "error", kept: "no" });
    const third = engine.sync();
    expect(engine.status).toMatchObject({
      state: "error",
      message: "Disk full",
    });
    await third;
    server.failure = null;
    server.signedOut = true;
    server.offline = false;
    await engine.sync();
    expect(engine.status.state).toBe("signedOut");
  });

  it("reports other failures as errors with their message", async () => {
    const { engine, server } = Engines.setup();
    server.failure = new Error("Disk full");
    await engine.start();
    expect(engine.status).toMatchObject({
      state: "error",
      message: "Disk full",
    });
  });

  it("stops retrying and reports signed out when the session ends", async () => {
    const { engine, server, timers } = Engines.setup();
    server.signedOut = true;
    await engine.start();
    expect(engine.status.state).toBe("signedOut");
    expect(timers.delays()).toStrictEqual([]);
  });

  it("undoes the last labeled action, then reports nothing to undo", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Buy milk"), "Added task");
    expect(engine.undoLabel).toBe("Added task");
    expect(engine.undo()).toStrictEqual({
      kind: "done",
      label: "Added task",
    });
    expect(Engines.titles(engine)).toStrictEqual([]);
    expect(engine.undo()).toStrictEqual({ kind: "nothing" });
  });

  it("redoes what was undone, in order, until something else is done", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Buy milk"), "Added milk");
    const [milk] = engine.state.task.values();
    assert.ok(milk !== undefined);
    const rename = (title: string): Command => ({
      id: `to ${title}`,
      type: "update",
      at: AT,
      target: { kind: "task", id: milk.id, changes: { title } },
    });
    engine.dispatch([rename("Buy oat milk")], "Renamed it");
    const removal = { kind: "task", entityId: milk.id } as const;
    engine.dispatch(
      [{ id: "gone", type: "delete", at: AT, ...removal }],
      "Deleted it",
    );
    for (const round of [1, 2]) {
      engine.undo();
      expect(Engines.titles(engine), `round ${String(round)}`).toStrictEqual([
        "Buy oat milk",
      ]);
      engine.undo();
      expect(Engines.titles(engine)).toStrictEqual(["Buy milk"]);
      engine.undo();
      expect(Engines.titles(engine)).toStrictEqual([]);
      expect(engine.redo()).toStrictEqual({
        kind: "done",
        label: "Added milk",
      });
      // Folding has no undo of its own, and leaves the rest to be redone.
      engine.dispatch(
        [
          {
            id: `fold${String(round)}`,
            type: "update",
            at: AT,
            target: {
              kind: "task",
              id: milk.id,
              changes: { collapsed: round === 1 },
            },
          },
        ],
        null,
      );
      expect(Engines.titles(engine)).toStrictEqual(["Buy milk"]);
      expect(engine.redo().kind).toBe("done");
      expect(Engines.titles(engine)).toStrictEqual(["Buy oat milk"]);
      expect(engine.redo().kind).toBe("done");
      expect(Engines.titles(engine)).toStrictEqual([]);
      expect(engine.redo()).toStrictEqual({ kind: "nothing" });
    }
    engine.undo();
    await engine.sync();
    expect(server.state.task.get(milk.id)?.deletedAt).toBeNull();
    engine.dispatch([rename("Buy soy milk")], "Renamed it");
    expect(engine.redo()).toStrictEqual({ kind: "nothing" });
  });

  it("does not record unlabeled actions for undo", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Buy milk"), null);
    expect(engine.undoLabel).toBeNull();
  });

  it("rejects an invalid command without applying or queueing anything", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    const result = engine.dispatch(
      [{ id: "x", type: "delete", at: AT, kind: "task", entityId: "missing" }],
      "Deleted",
    );
    expect(result.ok).toBe(false);
    expect(engine.status.queued).toBe(0);
    expect(engine.undoLabel).toBeNull();
  });

  it("drops a queued command the server state no longer allows, and says why", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    const project = new ProjectActions({
      state: engine.state,
      now: NOW,
      newId: TestIds.from("p"),
    }).add("Garden", null);
    for (const command of project) {
      server.apply(command);
    }
    await engine.sync();
    const projectId =
      [...engine.state.project.values()].find(
        (entry) => entry.name === "Garden",
      )?.id ?? "";
    server.offline = true;
    engine.dispatch(
      Engines.add(engine, "Plant tulips", { ...Engines.defaults, projectId }),
      null,
    );
    server.apply({
      id: "purge",
      type: "purge",
      kind: "project",
      entityId: projectId,
    });
    server.offline = false;
    await engine.sync();
    expect(engine.status.lost).toMatchObject([{ text: "Plant tulips" }]);
    expect(engine.status.lost[0]?.reason).not.toBe("");
    const reopened = Engines.setup({ storage, server });
    await reopened.engine.start();
    expect(reopened.engine.status.lost).toMatchObject([
      { text: "Plant tulips" },
    ]);
    engine.dismissLost();
    expect(engine.status.lost).toStrictEqual([]);
    expect(storage.lost.get("u1")).toStrictEqual([]);
    expect(Engines.titles(engine)).toStrictEqual([]);
    expect(engine.status.queued).toBe(0);
  });

  it("restores the saved workspace and queue before reaching the server", async () => {
    const first = Engines.setup();
    await first.engine.start();
    first.server.offline = true;
    first.engine.dispatch(Engines.add(first.engine, "Offline task"), null);
    await first.engine.sync();
    const second = Engines.setup({
      storage: first.storage,
      server: first.server,
    });
    const started = second.engine.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(Engines.titles(second.engine)).toStrictEqual(["Offline task"]);
    expect(second.engine.loaded).toBe(true);
    first.server.offline = false;
    await started;
    await second.engine.sync();
    expect(
      [...first.server.state.task.values()].map((task) => task.title),
    ).toStrictEqual(["Offline task"]);
  });

  it("starts over on a restored server, and sends what was waiting on top of it", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Made after the backup"), "Added task");
    engine.dispatch(Engines.add(engine, "Undone after it"), "Added task");
    engine.undo();
    await engine.sync();
    server.offline = true;
    engine.dispatch(Engines.add(engine, "Made offline"), "Added task");
    await engine.sync();
    server.restoreFirst();
    server.offline = false;
    await engine.sync();
    expect(Engines.titles(engine)).toStrictEqual(["Made offline"]);
    expect(server.state.task.size).toBe(1);
    expect(engine.status).toMatchObject({ state: "synced", queued: 0 });
    expect(engine.undoLabel).toBeNull();
    expect(engine.redo()).toStrictEqual({ kind: "nothing" });
  });

  it("keeps each account's data and queue apart", async () => {
    const first = Engines.setup();
    await first.engine.start();
    first.server.offline = true;
    first.engine.dispatch(Engines.add(first.engine, "Private"), null);
    await first.engine.sync();
    const other = Engines.setup({ storage: first.storage, userId: "u2" });
    await other.engine.start();
    expect(Engines.titles(other.engine)).toStrictEqual([]);
    expect(other.server.received).toStrictEqual([]);
    expect(first.storage.queues.get("u1")).toHaveLength(1);
  });

  it("sends the changes of two tabs that were closed offline", async () => {
    const first = Engines.setup();
    await first.engine.start();
    const second = Engines.setup({
      storage: first.storage,
      server: first.server,
    });
    await second.engine.start();
    first.server.offline = true;
    first.engine.dispatch(Engines.add(first.engine, "From one tab"), null);
    second.engine.dispatch(Engines.add(second.engine, "From the other"), null);
    await Promise.all([first.engine.sync(), second.engine.sync()]);
    const later = Engines.setup({
      storage: first.storage,
      server: first.server,
    });
    first.server.offline = false;
    await later.engine.start();
    expect(Engines.titles(later.engine).sort()).toStrictEqual([
      "From one tab",
      "From the other",
    ]);
    expect(first.storage.queues.get("u1")).toStrictEqual([]);
  });

  it("changes nothing more once it is stopped, until it starts again", async () => {
    const { engine, server, storage, timers } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Still on its way"), null);
    const saved = storage.snapshots.get("u1");
    const running = engine.sync();
    engine.stop();
    await running;
    expect(storage.snapshots.get("u1")).toBe(saved);
    expect(timers.scheduled.size).toBe(0);
    expect(storage.queues.get("u1")).toHaveLength(1);
    await engine.start();
    expect(server.state.task.size).toBe(1);
    expect(storage.queues.get("u1")).toStrictEqual([]);
  });

  it("sends a change made while the last sync is being saved", async () => {
    const { engine, server, storage, timers } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "First"), null);
    const save = storage.save.bind(storage);
    vi.spyOn(storage, "save").mockImplementationOnce(async (...args) => {
      engine.dispatch(Engines.add(engine, "Second"), null);
      timers.runAll();
      return save(...args);
    });
    await engine.sync();
    expect(timers.delays()).toStrictEqual([0]);
    timers.runAll();
    await engine.sync();
    expect(server.state.task.size).toBe(2);
  });

  it("does not retry after a failure that comes once it is stopped", async () => {
    const { engine, server, timers } = Engines.setup();
    await engine.start();
    server.offline = true;
    const running = engine.sync();
    engine.stop();
    await running;
    expect(timers.scheduled.size).toBe(0);
  });

  it("says so when the browser does not keep changes", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    storage.full = true;
    server.offline = true;
    engine.dispatch(Engines.add(engine, "Fragile"), null);
    await engine.sync();
    expect(engine.status.message).toContain("did not save your changes");
    expect(engine.status.kept).toBe("no");
  });

  it("says so as soon as a slow browser fails to keep a change", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    server.offline = true;
    const failing = Promise.withResolvers<undefined>();
    vi.spyOn(storage, "enqueue").mockReturnValueOnce(failing.promise);
    engine.dispatch(Engines.add(engine, "Fragile"), null);
    await engine.sync();
    expect(engine.status.message).toContain("saved on this device");
    expect(engine.status.kept).toBe("saving");
    failing.reject(new Error("QuotaExceededError"));
    await vi.waitFor(() => {
      expect(engine.status.message).toContain("did not save your changes");
    });
  });

  it("says a change is kept only once the device has it", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    server.offline = true;
    const slow = Promise.withResolvers<undefined>();
    vi.spyOn(storage, "enqueue").mockReturnValueOnce(slow.promise);
    engine.dispatch(Engines.add(engine, "Slow"), null);
    await engine.sync();
    expect(engine.status.kept).toBe("saving");
    slow.resolve(undefined);
    await vi.waitFor(() => {
      expect(engine.status.kept).toBe("yes");
    });
  });

  it("keeps waiting changes when the device has nothing else of the account", async () => {
    const first = Engines.setup();
    await first.engine.start();
    await first.storage.enqueue("u1", Engines.add(first.engine, "Only this"));
    first.storage.snapshots.clear();
    const second = Engines.setup({
      storage: first.storage,
      server: first.server,
    });
    await second.engine.start();
    expect(Engines.titles(second.engine)).toStrictEqual(["Only this"]);
    expect(second.engine.status.lost).toStrictEqual([]);
    expect(first.server.state.task.size).toBe(1);
  });

  it("takes no changes while it is stopped", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    engine.stop();
    expect(engine.dispatch(Engines.add(engine, "Too late"), null).ok).toBe(
      false,
    );
    expect(Engines.titles(engine)).toStrictEqual([]);
  });

  it("keeps a change on the device once there is room again, in order", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    server.offline = true;
    storage.full = true;
    engine.dispatch(Engines.add(engine, "First"), null);
    await engine.sync();
    storage.full = false;
    engine.dispatch(Engines.add(engine, "Second"), null);
    await engine.sync();
    expect(storage.queues.get("u1")?.map(({ type }) => type)).toStrictEqual([
      "put",
      "put",
    ]);
    const later = Engines.setup({ storage, server });
    server.offline = false;
    await later.engine.start();
    expect(Engines.titles(later.engine)).toStrictEqual(["First", "Second"]);
  });

  it("keeps a refused change in the queue until its words are saved", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a version that is not this one wrote it
    const broken = Engines.add(engine, "Doomed").map((command) => ({
      ...command,
      type: "unknown",
    })) as unknown as Command[];
    await storage.enqueue("u1", broken);
    storage.full = true;
    const second = Engines.setup({ storage, server });
    await second.engine.start();
    expect(storage.queues.get("u1")).toHaveLength(1);
    storage.full = false;
    await second.engine.sync();
    expect(storage.queues.get("u1")).toStrictEqual([]);
    expect(storage.lost.get("u1")).toMatchObject([{ text: "Doomed" }]);
  });

  it("waits for the server before it gives up a change that does not fit", async () => {
    const { engine, server, storage } = Engines.setup();
    await engine.start();
    const old = storage.snapshots.get("u1");
    engine.dispatch(Engines.add(engine, "Known elsewhere"), null);
    await engine.sync();
    const [task] = [...engine.state.task.values()];
    server.offline = true;
    engine.dispatch(
      [
        {
          id: "late",
          type: "update",
          at: AT,
          target: {
            kind: "task",
            id: task?.id ?? "",
            changes: { priority: 1 },
          },
        },
      ],
      null,
    );
    await engine.sync();
    assert.ok(old !== undefined);
    storage.snapshots.set("u1", old);
    const later = Engines.setup({ storage, server });
    server.offline = false;
    await later.engine.start();
    expect(later.engine.status.lost).toStrictEqual([]);
    expect(later.engine.state.task.get(task?.id ?? "")?.priority).toBe(1);
  });

  it("plans no sync once a listener has stopped it", async () => {
    const { engine, server, timers } = Engines.setup();
    await engine.start();
    const unsubscribeFirst = engine.subscribe(() => {
      engine.stop();
    });
    engine.dispatch(Engines.add(engine, "Last words"), null);
    unsubscribeFirst();
    expect(timers.delays()).toStrictEqual([]);
    server.offline = true;
    const unsubscribe = engine.subscribe(() => {
      if (engine.status.state === "offline") {
        engine.stop();
      }
    });
    await engine.start();
    unsubscribe();
    expect(engine.status.state).toBe("offline");
    expect(timers.delays()).toStrictEqual([]);
  });

  it("refuses an invalid change before it reaches the queue", async () => {
    const { engine } = Engines.setup();
    await engine.start();
    const [command] = Engines.add(engine, "Too long");
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- what a mistake in the app would hand over
    const broken = { ...command, id: "" } as Command;
    expect(engine.dispatch([broken], null)).toMatchObject({ ok: false });
    expect(engine.status.queued).toBe(0);
  });

  it("sets aside a queued change this version cannot read, and sends the rest", async () => {
    const first = Engines.setup();
    await first.engine.start();
    const good = Engines.add(first.engine, "Good");
    const bad = { id: "bad", type: "unknown", taskId: "t" } as unknown;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a version that is not this one wrote it
    await first.storage.enqueue("u1", [bad as Command, ...good]);
    const second = Engines.setup({
      storage: first.storage,
      server: first.server,
    });
    await second.engine.start();
    expect(Engines.titles(second.engine)).toStrictEqual(["Good"]);
    expect(second.engine.status).toMatchObject({
      state: "synced",
      lost: [{ id: "bad" }],
    });
    expect(first.storage.queues.get("u1")).toStrictEqual([]);
  });

  it("says why when an undo is no longer possible", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    engine.dispatch(Engines.add(engine, "Gone soon"), "Added task");
    await engine.sync();
    const id = [...engine.state.task.keys()][0] ?? "";
    server.apply({ id: "purge", type: "purge", kind: "task", entityId: id });
    await engine.sync();
    expect(engine.undo()).toMatchObject({
      kind: "failed",
      label: "Added task",
    });
  });

  it("notifies subscribers until they unsubscribe or the engine stops", async () => {
    const { engine } = Engines.setup();
    const listener = vi.fn<() => void>();
    const unsubscribe = engine.subscribe(listener);
    await engine.start();
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    unsubscribe();
    engine.dispatch(Engines.add(engine, "Quiet"), null);
    expect(listener).toHaveBeenCalledTimes(calls);
    const second = vi.fn<() => void>();
    engine.subscribe(second);
    engine.stop();
    engine.dispatch(Engines.add(engine, "Quieter"), null);
    expect(second).not.toHaveBeenCalled();
  });

  it("sends a long queue in requests the server accepts, in order", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    const sizes: number[] = [];
    const send = server.send.bind(server);
    vi.spyOn(server, "send").mockImplementation(async (commands, since) => {
      sizes.push(commands.length);
      return send(commands, since);
    });
    const names = Array.from({ length: 1100 }, (_, i) => `Task ${String(i)}`);
    for (const name of names) {
      engine.dispatch(Engines.add(engine, name), null);
    }
    await engine.sync();
    expect(sizes).toStrictEqual([500, 500, 100]);
    expect(Engines.titles(engine)).toStrictEqual(names);
    expect(engine.status).toMatchObject({ state: "synced", queued: 0 });
  });

  it("splits a queue with long text by its size", async () => {
    const { engine, server } = Engines.setup();
    await engine.start();
    const sizes: number[] = [];
    const send = server.send.bind(server);
    vi.spyOn(server, "send").mockImplementation(async (commands, since) => {
      sizes.push(JSON.stringify(commands).length);
      return send(commands, since);
    });
    for (let i = 0; i < 100; i++) {
      const [command] = Engines.add(engine, `Long ${String(i)}`);
      if (command?.type === "put" && command.target.kind === "task") {
        const value = {
          ...command.target.value,
          description: "x".repeat(16_000),
        };
        engine.dispatch(
          [{ ...command, target: { kind: "task", value } }],
          null,
        );
      }
    }
    await engine.sync();
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThan(700_000);
    expect(Engines.titles(engine)).toHaveLength(100);
  });

  it("shares one run between concurrent sync calls", async () => {
    const { engine, server } = Engines.setup();
    const spy = vi.spyOn(server, "changes");
    await Promise.all([engine.sync(), engine.sync()]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
