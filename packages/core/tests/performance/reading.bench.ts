/** @file Speed budgets for what runs on each key press: reading a line, and matching a query. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import {
  QueryMatcher,
  QueryParser,
  TaskLineParser,
  TimeZone,
} from "../../src/index.ts";
import { Sample, TODAY } from "../context.ts";

describe("reading while someone types", () => {
  it("reads a full line within a frame", async ({ bench }) => {
    const context = Sample.lineContext();
    const line =
      "Call the plumber every 2nd tue at 4pm #Home Improvement p1 @phone !30m {jan 15} for 45m";

    const { latency } = await bench("read a line", () => {
      TaskLineParser.parse(line, context);
    }).run();

    expect(latency.p99, "p99 in ms").toBeLessThan(10);
  });

  it("matches 5,000 tasks within a tenth of a second", async ({ bench }) => {
    const tasks = Array.from({ length: 5_000 }, (_, index) =>
      Sample.task({
        id: `t${String(index)}`,
        title: `Task ${String(index)}`,
        priority: index % 2 === 0 ? 1 : 4,
        labels: index % 3 === 0 ? ["phone"] : [],
      }),
    );
    const context = {
      today: TODAY,
      zone: new TimeZone("UTC"),
      projects: new Map([["inbox", Sample.project({ id: "inbox" })]]),
      sections: new Map(),
    };
    const [node] = QueryParser.parse(
      "(p1 | @phone) & !#Work & search: 9",
      Sample.lineContext(),
    );
    assert.ok(node !== undefined);
    const matching = (): number =>
      tasks.filter((task) => QueryMatcher.matches(task, node, context)).length;
    expect(matching()).toBeGreaterThan(500);

    const { latency } = await bench("match 5,000 tasks", () => {
      matching();
    }).run();

    expect(latency.p99, "p99 in ms").toBeLessThan(100);
  });
});
