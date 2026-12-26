/** @file Tests that Help tells the truth: every example does what the text beside it says. */

import { TermParser, QueryParser, TaskLineParser } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  FILTER_GUIDE,
  ReadingContexts,
  TASK_SYNTAX,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

const ws = new Workspace();
const context = {
  ...new ReadingContexts(ws.state).forLine(ws.now),
  projects: ["Home"],
  sections: new Map([["home", ["Supplies"]]]),
  people: new Map([["home", ["Ana"]]]),
};

describe("Help", () => {
  it.each(
    TASK_SYNTAX.flatMap(({ kind, word, examples }) =>
      examples.map((example) => ({ kind, word, example })),
    ),
  )("shows a $kind in: $example", ({ kind, word, example }) => {
    const draft = TaskLineParser.parse(example, context);
    expect(draft.tokens.map((token) => token.kind)).toContain(kind);
    // Everything after the title is recognized, so nothing is left behind in it.
    expect(draft.title).not.toMatch(/[#@/+!{}*]/);
    expect(draft.due?.recurrence !== null).toBe(
      draft.due === null || word === "repeat",
    );
  });

  const written = FILTER_GUIDE.flatMap(({ rows }) =>
    rows.flatMap(({ query, also = [] }) => [query, ...also]),
  );

  it.each(written)("shows a filter that works: %s", (query) => {
    expect(QueryParser.parse(query, context).length).toBeGreaterThan(0);
  });

  it("leaves out no word that filters know", () => {
    expect(written).toStrictEqual(
      expect.arrayContaining([...TermParser.words]),
    );
  });

  it.each(
    ["date", "due", "deadline", "created"].flatMap((word) =>
      ["", " before", " after"].map((when) => `${word}${when}:`),
    ),
  )("shows how to write %s", (start) => {
    expect(written.some((query) => query.startsWith(start))).toBe(true);
  });
});
