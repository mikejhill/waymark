/** @file Tests for finding the person a task line names. */

import type { Member } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { assigneeIn, withChange, type WorkspaceState } from "../src/index.js";
import { project, put, seeded, T0, applyAll, team } from "./fixtures.js";

/** Someone who has a project or a team. */
function member(projectId: string, userId: string, name: string): Member {
  return {
    id: `${projectId}-${userId}`,
    projectId,
    userId,
    name,
    role: "editor",
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
  };
}

/** A workspace of Mika, whose project Home is shared with the people given. */
function shared(...others: readonly Member[]): WorkspaceState {
  return [member("p1", "u1", "Mika"), ...others].reduce(
    (state, entity) =>
      withChange(state, { kind: "member", id: entity.id, entity }),
    { ...seeded(), userId: "u1" },
  );
}

describe("the person a task line names", () => {
  it("is found by name, however it is written", () => {
    const state = shared(member("p1", "u2", "Bo"));
    expect(assigneeIn(state, "p1", "Bo")).toBe("u2");
    expect(assigneeIn(state, "p1", "bO")).toBe("u2");
    expect(assigneeIn(state, "p1", "Mika")).toBe("u1");
  });

  it("is nobody without a name, or with one that no member has", () => {
    const state = shared(member("p1", "u2", "Bo"));
    expect(assigneeIn(state, "p1", null)).toBeNull();
    expect(assigneeIn(state, "p1", "Cy")).toBeNull();
    expect(assigneeIn(state, "p1", "u2")).toBeNull();
  });

  it("is the user for me, unless someone has that name", () => {
    expect(assigneeIn(shared(member("p1", "u2", "Bo")), "p1", "Me")).toBe("u1");
    // A task is written with its person's name, so editing one must not move it.
    expect(assigneeIn(shared(member("p1", "u2", "Me")), "p1", "me")).toBe("u2");
  });

  it("has to be in the project, or in its team", () => {
    const state = applyAll(
      shared(member("team1", "u3", "Cy"), member("p2", "u4", "Di")),
      [
        put({ kind: "team", value: team() }),
        put({
          kind: "project",
          value: project({ id: "plan", name: "Plan", teamId: "team1" }),
        }),
      ],
    );
    expect(assigneeIn(state, "plan", "Cy")).toBe("u3");
    expect(assigneeIn(state, "p1", "Cy")).toBeNull();
    expect(assigneeIn(state, "p1", "Di")).toBeNull();
  });
});
