/** @file Tests for reading the progress setting. */

import { describe, expect, it } from "vitest";

import {
  emptyState,
  progressSettingOf,
  withChange,
  type WorkspaceState,
} from "../src/index.ts";

/** A workspace whose progress setting holds some text. */
function withProgress(value: string): WorkspaceState {
  const at = "2026-12-18T09:00:00.000Z";
  return withChange(emptyState(), {
    kind: "setting",
    id: "progress",
    entity: {
      id: "progress",
      value,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    },
  });
}

describe("progressSettingOf", () => {
  it("reads a stored plan", () => {
    const plan = {
      on: true,
      goals: [{ from: "2026-12-18", daily: 5, weekly: 25 }],
      daysOff: [6, 0],
      breaks: [{ from: "2026-12-20", to: null }],
    };
    expect(progressSettingOf(withProgress(JSON.stringify(plan)))).toStrictEqual(
      plan,
    );
  });

  it.each(["", "{", "{}", '{"on":true,"goals":[],"daysOff":[],"breaks":[]}'])(
    "is nothing for %j",
    (value) => {
      expect(progressSettingOf(withProgress(value))).toBeNull();
    },
  );

  it("is nothing when it was never set", () => {
    expect(progressSettingOf(emptyState())).toBeNull();
  });
});
