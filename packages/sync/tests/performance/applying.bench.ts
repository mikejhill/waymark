/** @file Speed budgets for applying changes, which happens on every action and for each answer of the server. */

import { describe, expect, it } from "vitest";

import { CommandRunner } from "../../src/index.ts";
import { Sample, T1 } from "../fixtures.ts";

describe("applying changes", () => {
  const state = Sample.applyAll(
    Sample.seeded(),
    Array.from({ length: 2_000 }, (_, index) =>
      Sample.put({
        kind: "task",
        value: Sample.task({ id: `t${String(index)}` }),
      }),
    ),
  );

  it("changes one task among 2,000 within a frame", async ({ bench }) => {
    const { latency } = await bench("change a task", () => {
      CommandRunner.applyTo(state, {
        id: "c",
        type: "update",
        at: T1,
        target: { kind: "task", id: "t7", changes: { priority: 1 } },
      });
    }).run();

    expect(latency.p99, "p99 in ms").toBeLessThan(16);
  });
});
