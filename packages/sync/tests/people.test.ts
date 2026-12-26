/** @file Tests for finding the person a task line names. */

import type { Member } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  Assignees,
  WorkspaceStates,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T0 } from "./fixtures.ts";

/** Makes projects with members. */
class People {
  /** Someone who has a project or a team. */
  static member(projectId: string, userId: string, name: string): Member {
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
  static shared(...others: readonly Member[]): WorkspaceState {
    return [People.member("p1", "u1", "Mika"), ...others].reduce(
      (state, entity) =>
        WorkspaceStates.withChange(state, {
          kind: "member",
          id: entity.id,
          entity,
        }),
      { ...Sample.seeded(), userId: "u1" },
    );
  }
}

describe("the person a task line names", () => {
  it("is found by name, however it is written", () => {
    const state = People.shared(People.member("p1", "u2", "Bo"));
    expect(new Assignees(state).find("p1", "Bo")).toBe("u2");
    expect(new Assignees(state).find("p1", "bO")).toBe("u2");
    expect(new Assignees(state).find("p1", "Mika")).toBe("u1");
  });

  it("is nobody without a name, or with one that no member has", () => {
    const state = People.shared(People.member("p1", "u2", "Bo"));
    expect(new Assignees(state).find("p1", null)).toBeNull();
    expect(new Assignees(state).find("p1", "Cy")).toBeNull();
    expect(new Assignees(state).find("p1", "u2")).toBeNull();
  });

  it("is the user for me, unless someone has that name", () => {
    expect(
      new Assignees(People.shared(People.member("p1", "u2", "Bo"))).find(
        "p1",
        "Me",
      ),
    ).toBe("u1");
    // A task is written with its person's name, so editing one must not move it.
    expect(
      new Assignees(People.shared(People.member("p1", "u2", "Me"))).find(
        "p1",
        "me",
      ),
    ).toBe("u2");
  });

  it("has to be in the project, or in its team", () => {
    const state = Sample.applyAll(
      People.shared(
        People.member("team1", "u3", "Cy"),
        People.member("p2", "u4", "Di"),
      ),
      [
        Sample.put({ kind: "team", value: Sample.team() }),
        Sample.put({
          kind: "project",
          value: Sample.project({ id: "plan", name: "Plan", teamId: "team1" }),
        }),
      ],
    );
    expect(new Assignees(state).find("plan", "Cy")).toBe("u3");
    expect(new Assignees(state).find("p1", "Cy")).toBeNull();
    expect(new Assignees(state).find("p1", "Di")).toBeNull();
  });
});
