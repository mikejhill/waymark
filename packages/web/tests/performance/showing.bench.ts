/** @file Speed budgets for working out what a screen shows, which happens on every change. */

import { describe, expect, it } from "vitest";

import { TaskLineActions, ViewResolver } from "../../src/workspace/index.ts";
import { Workspace, Workspaces } from "../workspace-fixtures.ts";

/** A workspace with many tasks. */
class Long {
  /** Tasks with dates, priorities, and labels. */
  static workspace(count: number): Workspace {
    const ws = new Workspace();
    for (let index = 0; index < count; index++) {
      const line = `Task ${String(index)} ${index % 2 === 0 ? "today" : "fri"} p${String((index % 4) + 1)} @home`;
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }
}

describe("showing 1,000 tasks", () => {
  const ws = Long.workspace(1_000);

  it.for(["inbox", "today", "upcoming"] as const)(
    "works out %s within a tenth of a second",
    async (id, { bench }) => {
      const { latency } = await bench(`resolve ${id}`, () => {
        new ViewResolver(ws.state).resolve({ kind: "builtin", id }, ws.now);
      }).run();

      expect(latency.p99, "p99 in ms").toBeLessThan(100);
    },
  );
});
