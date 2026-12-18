/** @file Tests for the local-first sync engine: instant apply, queueing, retry, undo, and recovery (P3, P4). */

import { describe, expect, it, vi } from "vitest";

import { parseTaskLine } from "@waymark/core";
import type { Command } from "@waymark/sync";

import { SyncEngine, type EngineOptions } from "../src/sync/index.js";
import {
  addProject,
  addTask,
  lineContextFor,
  type AddDefaults,
} from "../src/workspace/index.js";
import {
  AT,
  FakeServer,
  idSource,
  ManualTimers,
  MemoryStorage,
  NOW,
} from "./fakes.js";

const DEFAULTS: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** An engine wired to fakes. */
function setup(overrides: Partial<EngineOptions> = {}): {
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
    transport: server,
    storage,
    timers,
    newId: idSource("c"),
    ...overrides,
  });
  return { engine, server, storage, timers };
}

/** Commands adding a task from a line, against the engine's current state. */
function add(
  engine: SyncEngine,
  line: string,
  defaults: AddDefaults = DEFAULTS,
): Command[] {
  const ids = idSource(`${line.replace(/\W/g, "")}-`);
  const context = { state: engine.state, now: NOW, newId: ids };
  return addTask(
    context,
    parseTaskLine(line, lineContextFor(engine.state, NOW)),
    defaults,
  );
}

/** Titles of the live tasks in a state. */
function titles(engine: SyncEngine): string[] {
  return [...engine.state.task.values()]
    .filter((task) => task.deletedAt === null)
    .map((task) => task.title);
}

describe("SyncEngine", () => {
  it("loads the server workspace on start", async () => {
    const { engine } = setup();
    await engine.start();
    expect(engine.loaded).toBe(true);
    expect(engine.status.state).toBe("synced");
    expect(engine.state.project.get("inbox")?.name).toBe("Inbox");
  });

  it("shows a dispatched task before the server has it", async () => {
    const { engine, server } = setup();
    await engine.start();
    expect(engine.dispatch(add(engine, "Buy milk"), "Added task")).toEqual({
      ok: true,
    });
    expect(titles(engine)).toEqual(["Buy milk"]);
    expect(engine.status).toMatchObject({ state: "queued", queued: 1 });
    expect(server.received).toHaveLength(0);
  });

  it("sends queued commands and settles on the server's state", async () => {
    const { engine, server } = setup();
    await engine.start();
    engine.dispatch(add(engine, "Buy milk"), null);
    await engine.sync();
    expect(server.received).toHaveLength(1);
    expect(engine.status).toMatchObject({ state: "synced", queued: 0 });
    expect(titles(engine)).toEqual(["Buy milk"]);
  });

  it("schedules a sync right after a dispatch", async () => {
    const { engine, timers, server } = setup();
    await engine.start();
    engine.dispatch(add(engine, "Buy milk"), null);
    expect(timers.delays()).toEqual([0]);
    timers.runAll();
    await engine.sync();
    expect(server.received).toHaveLength(1);
  });

  it("keeps working offline and retries with growing delays", async () => {
    const { engine, server, timers } = setup();
    await engine.start();
    server.offline = true;
    engine.dispatch(add(engine, "Call mom"), null);
    timers.scheduled.clear();
    await engine.sync();
    expect(engine.status.state).toBe("offline");
    expect(engine.status.message).toContain("saved on this device");
    expect(timers.delays()).toEqual([1_000]);
    await engine.sync();
    expect(timers.delays()).toEqual([2_000]);
    server.offline = false;
    await engine.sync();
    expect(engine.status.state).toBe("synced");
    expect([...server.state.task.values()].map((task) => task.title)).toEqual([
      "Call mom",
    ]);
  });

  it("reports other failures as errors with their message", async () => {
    const { engine, server } = setup();
    server.failure = new Error("Disk full");
    await engine.start();
    expect(engine.status).toMatchObject({
      state: "error",
      message: "Disk full",
    });
  });

  it("stops retrying and reports signed out when the session ends", async () => {
    const { engine, server, timers } = setup();
    server.signedOut = true;
    await engine.start();
    expect(engine.status.state).toBe("signedOut");
    expect(timers.delays()).toEqual([]);
  });

  it("undoes the last labeled action, then reports nothing to undo", async () => {
    const { engine } = setup();
    await engine.start();
    engine.dispatch(add(engine, "Buy milk"), "Added task");
    expect(engine.undoLabel).toBe("Added task");
    expect(engine.undo()).toBe("Added task");
    expect(titles(engine)).toEqual([]);
    expect(engine.undo()).toBeNull();
  });

  it("does not record unlabeled actions for undo", async () => {
    const { engine } = setup();
    await engine.start();
    engine.dispatch(add(engine, "Buy milk"), null);
    expect(engine.undoLabel).toBeNull();
  });

  it("rejects an invalid command without applying or queueing anything", async () => {
    const { engine } = setup();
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
    const onRejected = vi.fn<(message: string) => void>();
    const { engine, server } = setup({ onRejected });
    await engine.start();
    const project = addProject(
      { state: engine.state, now: NOW, newId: idSource("p") },
      "Garden",
      null,
    );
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
      add(engine, "Plant tulips", { ...DEFAULTS, projectId }),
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
    expect(onRejected).toHaveBeenCalled();
    expect(titles(engine)).toEqual([]);
    expect(engine.status.queued).toBe(0);
  });

  it("restores the saved workspace and queue before reaching the server", async () => {
    const first = setup();
    await first.engine.start();
    first.server.offline = true;
    first.engine.dispatch(add(first.engine, "Offline task"), null);
    await first.engine.sync();
    const second = setup({ storage: first.storage, transport: first.server });
    const started = second.engine.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(titles(second.engine)).toEqual(["Offline task"]);
    expect(second.engine.loaded).toBe(true);
    first.server.offline = false;
    await started;
    await second.engine.sync();
    expect(
      [...first.server.state.task.values()].map((task) => task.title),
    ).toEqual(["Offline task"]);
  });

  it("ignores a snapshot saved for another user", async () => {
    const { engine, storage } = setup();
    storage.snapshot = {
      userId: "someone-else",
      rev: 9,
      changes: [],
      pending: [],
    };
    await engine.start();
    expect(engine.state.project.has("inbox")).toBe(true);
  });

  it("notifies subscribers until they unsubscribe or the engine stops", async () => {
    const { engine } = setup();
    const listener = vi.fn<() => void>();
    const unsubscribe = engine.subscribe(listener);
    await engine.start();
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    unsubscribe();
    engine.dispatch(add(engine, "Quiet"), null);
    expect(listener).toHaveBeenCalledTimes(calls);
    const second = vi.fn<() => void>();
    engine.subscribe(second);
    engine.stop();
    engine.dispatch(add(engine, "Quieter"), null);
    expect(second).not.toHaveBeenCalled();
  });

  it("sends a long queue in requests the server accepts, in order", async () => {
    const { engine, server } = setup();
    await engine.start();
    const sizes: number[] = [];
    const send = server.send.bind(server);
    vi.spyOn(server, "send").mockImplementation((commands, since) => {
      sizes.push(commands.length);
      return send(commands, since);
    });
    const names = Array.from({ length: 1100 }, (_, i) => `Task ${String(i)}`);
    for (const name of names) {
      engine.dispatch(add(engine, name), null);
    }
    await engine.sync();
    expect(sizes).toEqual([500, 500, 100]);
    expect(titles(engine)).toEqual(names);
    expect(engine.status).toMatchObject({ state: "synced", queued: 0 });
  });

  it("splits a queue with long text by its size", async () => {
    const { engine, server } = setup();
    await engine.start();
    const sizes: number[] = [];
    const send = server.send.bind(server);
    vi.spyOn(server, "send").mockImplementation((commands, since) => {
      sizes.push(JSON.stringify(commands).length);
      return send(commands, since);
    });
    for (let i = 0; i < 100; i++) {
      const [command] = add(engine, `Long ${String(i)}`);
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
    expect(titles(engine)).toHaveLength(100);
  });

  it("shares one run between concurrent sync calls", async () => {
    const { engine, server } = setup();
    const spy = vi.spyOn(server, "changes");
    await Promise.all([engine.sync(), engine.sync()]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
