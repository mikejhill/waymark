/** @file Tests for teams on the server: who gets what, moving projects, leaving, and copies that stay the same. */

import type { Folder, Label, SavedView, Team } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { Dice, Ids } from "./harness.ts";
import { Made, Group } from "./sharing-fixtures.ts";

/** Makes a team, and compares what everyone in it has. */
class Crew {
  static readonly #crew: Team = {
    ...Made.base,
    id: "crew",
    name: "Crew",
    color: "slate",
    order: "V",
    collapsed: false,
  };
  static readonly #shelf: Folder = {
    ...Made.base,
    id: "shelf",
    teamId: "crew",
    name: "Shelf",
    order: "V",
    collapsed: false,
  };

  /** A label, personal unless it names a team. */
  static label(id: string, name: string, teamId: string | null = null): Label {
    return {
      ...Made.base,
      id,
      name,
      color: "slate",
      order: "V",
      favorite: false,
      teamId,
    };
  }

  /** Change a project. */
  static move(
    id: string,
    changes: Extract<
      Extract<Command, { type: "update" }>["target"],
      { kind: "project" }
    >["changes"],
  ): Command {
    return {
      id: Ids.next(),
      type: "update",
      at: Made.at,
      target: { kind: "project", id, changes },
    };
  }

  /** Ana's crew with Bo in it, holding a shelf, a project on it, a label, and a view. */
  static crew(): Group {
    const group = new Group();
    group.put("ana", { kind: "team", value: Crew.#crew });
    group.h.sharing.add("ana", "crew", "bo", "editor");
    group.put("ana", { kind: "folder", value: Crew.#shelf });
    group.put("ana", {
      kind: "project",
      value: Made.project("plan", { teamId: "crew", folderId: "shelf" }),
    });
    group.put("ana", { kind: "task", value: Made.task("p1", "plan") });
    group.put("ana", {
      kind: "label",
      value: Crew.label("l1", "urgent", "crew"),
    });
    group.put("ana", { kind: "view", value: Crew.#view("v1") });
    return group;
  }

  /** Ids of what someone has of the crew. */
  static held(state: WorkspaceState): string[] {
    return [
      ...state.team.keys(),
      ...state.folder.keys(),
      ...[...state.label.values()]
        .filter(({ teamId }) => teamId === "crew")
        .map(({ id }) => id),
      ...state.view.keys(),
      ...[...state.project.values()]
        .filter(({ teamId }) => teamId === "crew")
        .map(({ id }) => id),
    ];
  }

  /** What everyone in the crew should agree on. */
  static shared(state: WorkspaceState): string {
    const projects = [...state.project.values()].filter(
      ({ teamId }) => teamId === "crew",
    );
    const ids = new Set(projects.map(({ id }) => id));
    const tasks = [...state.task.values()].filter((t) => ids.has(t.projectId));
    const taskIds = new Set(tasks.map(({ id }) => id));
    const parts = [
      [...state.folder.values()].map(({ id, name }) => [id, name]),
      [...state.label.values()]
        .filter(({ teamId }) => teamId === "crew")
        .map(({ id, name, order }) => [id, name, order]),
      projects.map((p) => [p.id, p.name, p.order, p.folderId, p.deletedAt]),
      tasks.map((t) => [
        t.id,
        t.projectId,
        t.title,
        t.assigneeId ?? null,
        t.deletedAt,
      ]),
      [...state.comment.values()]
        .filter((c) => taskIds.has(c.taskId ?? ""))
        .map(({ id }) => [id]),
    ];
    return JSON.stringify(
      parts.map((part) => part.map((row) => JSON.stringify(row)).sort()),
    );
  }

  /** A saved view in the team. */
  static #view(id: string): SavedView {
    return {
      ...Made.base,
      id,
      name: id,
      query: "mine",
      color: "slate",
      order: "V",
      favorite: false,
      teamId: "crew",
    };
  }
}

describe("a team", () => {
  it("gives everything in it to everyone in it", () => {
    const group = Crew.crew();
    const everything = ["crew", "shelf", "l1", "v1", "plan"];
    expect(Crew.held(group.state("bo"))).toStrictEqual(everything);
    expect(group.state("bo").task.has("p1")).toBe(true);
    group.h.sharing.add("ana", "crew", "cy", "viewer");
    expect(Crew.held(group.state("cy"))).toStrictEqual(everything);
    expect(group.state("cy").task.has("p1")).toBe(true);
    expect(group.state("cy").project.has("team")).toBe(false);
    expect([...group.state("cy").notification.values()]).toMatchObject([
      { event: "shared", teamId: "crew", projectId: null, title: "Crew" },
    ]);
  });

  it("lets its people be given tasks in any of its projects", () => {
    const group = Crew.crew();
    expect(group.update("ana", "p1", { assigneeId: "bo" })).toBeNull();
    expect(group.state("bo").task.get("p1")?.assigneeId).toBe("bo");
  });

  it("keeps the same order for everyone but personal favorites", () => {
    const group = Crew.crew();
    group.run("bo", Crew.move("plan", { order: "k", favorite: true }));
    expect(group.state("ana").project.get("plan")).toMatchObject({
      order: "k",
      favorite: false,
    });
    expect(group.state("bo").project.get("plan")?.favorite).toBe(true);
  });

  it("lets a label share its name with a personal one", () => {
    const group = Crew.crew();
    expect(
      group.put("bo", { kind: "label", value: Crew.label("own", "urgent") }),
    ).toBeNull();
    expect(group.state("ana").label.has("own")).toBe(false);
    expect(
      group.put("bo", {
        kind: "label",
        value: Crew.label("l2", "Urgent", "crew"),
      }),
    ).toBe('A label named "Urgent" already exists');
  });
});

describe("moving a project", () => {
  it("into a team brings everything in it, and out takes it all back", () => {
    const group = Crew.crew();
    expect(group.run("ana", Crew.move("team", { teamId: "crew" }))).toBeNull();
    const bo = (): WorkspaceState => group.state("bo");
    expect(bo().section.has("s1")).toBe(true);
    expect(bo().task.has("t1")).toBe(true);
    expect(bo().comment.has("c1")).toBe(true);
    group.update("ana", "t1", { assigneeId: "bo" });
    expect(
      group.run("bo", Crew.move("team", { teamId: null, folderId: null })),
    ).toBe("Only the owner can do that");
    expect(group.run("ana", Crew.move("team", { teamId: null }))).toBeNull();
    expect(bo().project.has("team")).toBe(false);
    expect(bo().section.has("s1")).toBe(false);
    expect(bo().task.has("t1")).toBe(false);
    expect(bo().comment.has("c1")).toBe(false);
    expect(group.state("ana").task.get("t1")?.assigneeId).toBeNull();
  });

  it("is refused while it is shared with people by itself", () => {
    const group = Crew.crew();
    group.share("cy");
    expect(group.run("ana", Crew.move("team", { teamId: "crew" }))).toBe(
      "Stop sharing this project with people before moving it to a team",
    );
    expect(() => {
      group.h.sharing.add("ana", "plan", "cy", "viewer");
    }).toThrow("add people to the team instead");
  });

  it("by an editor works for their own projects", () => {
    const group = Crew.crew();
    group.put("bo", { kind: "project", value: Made.project("bos") });
    expect(group.run("bo", Crew.move("bos", { teamId: "crew" }))).toBeNull();
    expect(group.state("ana").project.get("bos")?.teamId).toBe("crew");
  });
});

describe("ending a team", () => {
  it("is for its owner; trash and back includes everything", () => {
    const group = Crew.crew();
    const change = (
      userId: string,
      type: "delete" | "restore" | "purge",
    ): string | null =>
      group.run(
        userId,
        type === "purge"
          ? { id: Ids.next(), type, kind: "team", entityId: "crew" }
          : {
              id: Ids.next(),
              type,
              at: Made.at,
              kind: "team",
              entityId: "crew",
            },
      );
    expect(change("bo", "delete")).toBe("Only the owner can do that");
    expect(change("ana", "delete")).toBeNull();
    expect(group.state("bo").project.get("plan")?.deletedAt).toBe(Made.at);
    expect(group.state("bo").task.get("p1")?.deletedAt).toBe(Made.at);
    expect(change("ana", "restore")).toBeNull();
    expect(group.state("bo").task.get("p1")?.deletedAt).toBeNull();
    expect(change("ana", "purge")).toBeNull();
    for (const userId of ["ana", "bo"]) {
      expect(Crew.held(group.state(userId))).toStrictEqual([]);
      expect(group.state(userId).member.size).toBe(0);
    }
  });

  it("leaves the projects of a folder that is deleted for good", () => {
    const group = Crew.crew();
    group.run("ana", {
      id: Ids.next(),
      type: "purge",
      kind: "folder",
      entityId: "shelf",
    });
    expect(group.state("bo").folder.size).toBe(0);
    expect(group.state("bo").project.get("plan")?.folderId).toBeNull();
  });

  it("for one person takes it away and frees their tasks", () => {
    const group = Crew.crew();
    group.h.sharing.add("ana", "crew", "cy", "editor");
    group.update("ana", "p1", { assigneeId: "bo" });
    group.h.sharing.remove("bo", "crew", "bo");
    expect(Crew.held(group.state("bo"))).toStrictEqual([]);
    expect(group.state("bo").task.has("p1")).toBe(false);
    expect(group.state("cy").task.get("p1")?.assigneeId).toBeNull();
    group.h.sharing.removeUser("ana");
    expect([...group.state("cy").member.values()]).toStrictEqual([]);
    expect(Crew.held(group.state("cy"))).toContain("plan");
  });
});

describe("every copy of a team", () => {
  it("stays the same through a long run of random changes", () => {
    const group = Crew.crew();
    group.h.sharing.add("ana", "crew", "cy", "editor");
    for (const userId of ["ana", "bo", "cy"]) {
      group.put(userId, {
        kind: "project",
        value: Made.project(`${userId}-own`),
      });
    }
    const dice = new Dice(7);
    const teams = ["crew", null];
    for (let step = 0; step < 500; step++) {
      const userId = dice.pick(["ana", "bo", "cy"]);
      const state = group.state(userId);
      const projectId = dice.pick(
        [...state.project.values()].filter((p) => !p.isInbox),
      ).id;
      const taskId = dice.pick([...state.task.keys(), "none"]);
      const actions = [
        () =>
          group.put(userId, {
            kind: "task",
            value: Made.task(Ids.next(), projectId),
          }),
        () =>
          group.put(userId, {
            kind: "section",
            value: Made.section(Ids.next(), projectId),
          }),
        () =>
          group.put(userId, {
            kind: "comment",
            value: Made.comment(Ids.next(), taskId),
          }),
        () => group.update(userId, taskId, { projectId, sectionId: null }),
        () =>
          group.update(userId, taskId, {
            assigneeId: dice.pick(["ana", "bo"]),
          }),
        () =>
          group.run(
            userId,
            Crew.move(projectId, { teamId: dice.pick(teams), folderId: null }),
          ),
        () => group.run(userId, Crew.move(projectId, { folderId: "shelf" })),
        () =>
          group.run(
            userId,
            Crew.move(projectId, { order: dice.pick(["B", "k"]) }),
          ),
        () =>
          group.remove(
            userId,
            dice.pick(["delete", "restore"]),
            "task",
            taskId,
          ),
        () =>
          group.remove(
            userId,
            dice.pick(["delete", "restore"]),
            "project",
            projectId,
          ),
        () => group.remove(userId, "purge", "task", taskId),
      ];
      dice.pick(actions)();
      const expected = Crew.shared(group.state("ana"));
      expect(Crew.shared(group.state("bo"))).toBe(expected);
      expect(Crew.shared(group.state("cy"))).toBe(expected);
    }
    const before = Crew.shared(group.state("bo"));
    group.h.workspace.invalidate();
    expect(Crew.shared(group.state("bo"))).toBe(before);
  });
});
