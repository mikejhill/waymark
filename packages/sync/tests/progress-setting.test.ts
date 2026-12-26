/** @file Tests for reading the progress setting. */

import { describe, expect, it } from "vitest";

import {
  WorkspaceStates,
  AccountSettings,
  type WorkspaceState,
} from "../src/index.ts";

/** Makes workspaces with a progress setting. */
class Goals {
  /** A workspace whose progress setting holds some text. */
  static withProgress(value: string): WorkspaceState {
    const at = "2026-12-18T09:00:00.000Z";
    return WorkspaceStates.withChange(WorkspaceStates.empty(), {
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
}

describe("progressSettingOf", () => {
  it("reads a stored plan", () => {
    const plan = {
      on: true,
      goals: [{ from: "2026-12-18", daily: 5, weekly: 25 }],
      daysOff: [6, 0],
      breaks: [{ from: "2026-12-20", to: null }],
    };
    expect(
      new AccountSettings(Goals.withProgress(JSON.stringify(plan))).progress(),
    ).toStrictEqual(plan);
  });

  it.each(["", "{", "{}", '{"on":true,"goals":[],"daysOff":[],"breaks":[]}'])(
    "is nothing for %j",
    (value) => {
      expect(
        new AccountSettings(Goals.withProgress(value)).progress(),
      ).toBeNull();
    },
  );

  it("is nothing when it was never set", () => {
    expect(new AccountSettings(WorkspaceStates.empty()).progress()).toBeNull();
  });
});
