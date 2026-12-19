/** @file Tests that Help tells the truth: every example does what the text beside it says. */

import { describe, expect, it } from "vitest";

import { parseQuery, parseTaskLine } from "@waymark/core";

import {
  FILTER_EXAMPLES,
  lineContextFor,
  TASK_SYNTAX,
} from "../src/workspace/index.js";
import { Workspace } from "./workspace-fixtures.js";

const ws = new Workspace();
const context = {
  ...lineContextFor(ws.state, ws.now),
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
    const draft = parseTaskLine(example, context);
    expect(draft.tokens.map((token) => token.kind)).toContain(kind);
    // Everything after the title is recognized, so nothing is left behind in it.
    expect(draft.title).not.toMatch(/[#@/+!{}*]/);
    expect(draft.due?.recurrence !== null).toBe(
      draft.due === null || word === "repeat",
    );
  });

  it.each(FILTER_EXAMPLES)("shows a filter that works: $query", ({ query }) => {
    expect(parseQuery(query, context).length).toBeGreaterThan(0);
  });
});
