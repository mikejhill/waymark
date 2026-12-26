/** @file Tests for teams on the server: who gets what, moving projects, leaving, and copies that stay the same. */

import type { Folder, Label, SavedView, Team } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  AT,
  BASE,
  comment,
  Group,
  nextId,
  project,
  section,
  task,
} from "./sharing-fixtures.ts";

const CREW: Team = {
  ...BASE,
  id: "crew",
  name: "Crew",
  color: "slate",
  order: "V",
  collapsed: false,
};

const SHELF: Folder = {
  ...BASE,
  id: "shelf",
  teamId: "crew",
  name: "Shelf",
  order: "V",
  collapsed: false,
};

/** A label, personal unless it names a team. */
function label(id: string, name: string, teamId: string | null = null): Label {
  return {
    ...BASE,
    id,
    name,
    color: "slate",
    order: "V",
    favorite: false,
    teamId,
  };
}

/** A saved view in the team. */
function view(id: string): SavedView {
  return {
    ...BASE,
    id,
    name: id,
    query: "mine",
    color: "slate",
    order: "V",
    favorite: false,
    teamId: "crew",
  };
}

/** Change a project. */
function move(
  id: string,
  changes: Extract<
    Extract<Command, { type: "update" }>["target"],
    { kind: "project" }
  >["changes"],
): Command {
  return {
    id: nextId(),
    type: "update",
    at: AT,
    target: { kind: "project", id, changes },
  };
}

/** Ana's crew with Bo in it, holding a shelf, a project on it, a label, and a view. */
function crew(): Group {
  const group = new Group();
  group.put("ana", { kind: "team", value: CREW });
  group.h.sharing.add("ana", "crew", "bo", "editor");
  group.put("ana", { kind: "folder", value: SHELF });
  group.put("ana", {
    kind: "project",
    value: project("plan", { teamId: "crew", folderId: "shelf" }),
  });
  group.put("ana", { kind: "task", value: task("p1", "plan") });
  group.put("ana", { kind: "label", value: label("l1", "urgent", "crew") });
  group.put("ana", { kind: "view", value: view("v1") });
  return group;
}

/** Ids of what someone has of the crew. */
function held(state: WorkspaceState): string[] {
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
function shared(state: WorkspaceState): string {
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

describe("a team", () => {
  it("gives everything in it to everyone in it", () => {
    const group = crew();
    const everything = ["crew", "shelf", "l1", "v1", "plan"];
    expect(held(group.state("bo"))).toStrictEqual(everything);
    expect(group.state("bo").task.has("p1")).toBe(true);
    group.h.sharing.add("ana", "crew", "cy", "viewer");
    expect(held(group.state("cy"))).toStrictEqual(everything);
    expect(group.state("cy").task.has("p1")).toBe(true);
    expect(group.state("cy").project.has("team")).toBe(false);
    expect([...group.state("cy").notification.values()]).toMatchObject([
      { event: "shared", teamId: "crew", projectId: null, title: "Crew" },
    ]);
  });

  it("lets its people be given tasks in any of its projects", () => {
    const group = crew();
    expect(group.update("ana", "p1", { assigneeId: "bo" })).toBeNull();
    expect(group.state("bo").task.get("p1")?.assigneeId).toBe("bo");
  });

  it("keeps the same order for everyone but personal favorites", () => {
    const group = crew();
    group.run("bo", move("plan", { order: "k", favorite: true }));
    expect(group.state("ana").project.get("plan")).toMatchObject({
      order: "k",
      favorite: false,
    });
    expect(group.state("bo").project.get("plan")?.favorite).toBe(true);
  });

  it("lets a label share its name with a personal one", () => {
    const group = crew();
    expect(
      group.put("bo", { kind: "label", value: label("own", "urgent") }),
    ).toBeNull();
    expect(group.state("ana").label.has("own")).toBe(false);
    expect(
      group.put("bo", { kind: "label", value: label("l2", "Urgent", "crew") }),
    ).toBe('A label named "Urgent" already exists');
  });
});

describe("moving a project", () => {
  it("into a team brings everything in it, and out takes it all back", () => {
    const group = crew();
    expect(group.run("ana", move("team", { teamId: "crew" }))).toBeNull();
    const bo = (): WorkspaceState => group.state("bo");
    expect(bo().section.has("s1")).toBe(true);
    expect(bo().task.has("t1")).toBe(true);
    expect(bo().comment.has("c1")).toBe(true);
    group.update("ana", "t1", { assigneeId: "bo" });
    expect(
      group.run("bo", move("team", { teamId: null, folderId: null })),
    ).toBe("Only the owner can do that");
    expect(group.run("ana", move("team", { teamId: null }))).toBeNull();
    expect(bo().project.has("team")).toBe(false);
    expect(bo().section.has("s1")).toBe(false);
    expect(bo().task.has("t1")).toBe(false);
    expect(bo().comment.has("c1")).toBe(false);
    expect(group.state("ana").task.get("t1")?.assigneeId).toBeNull();
  });

  it("is refused while it is shared with people by itself", () => {
    const group = crew();
    group.share("cy");
    expect(group.run("ana", move("team", { teamId: "crew" }))).toBe(
      "Stop sharing this project with people before moving it to a team",
    );
    expect(() => {
      group.h.sharing.add("ana", "plan", "cy", "viewer");
    }).toThrow("add people to the team instead");
  });

  it("by an editor works for their own projects", () => {
    const group = crew();
    group.put("bo", { kind: "project", value: project("bos") });
    expect(group.run("bo", move("bos", { teamId: "crew" }))).toBeNull();
    expect(group.state("ana").project.get("bos")?.teamId).toBe("crew");
  });
});

describe("ending a team", () => {
  it("is for its owner; trash and back includes everything", () => {
    const group = crew();
    const change = (
      userId: string,
      type: "delete" | "restore" | "purge",
    ): string | null =>
      group.run(
        userId,
        type === "purge"
          ? { id: nextId(), type, kind: "team", entityId: "crew" }
          : { id: nextId(), type, at: AT, kind: "team", entityId: "crew" },
      );
    expect(change("bo", "delete")).toBe("Only the owner can do that");
    expect(change("ana", "delete")).toBeNull();
    expect(group.state("bo").project.get("plan")?.deletedAt).toBe(AT);
    expect(group.state("bo").task.get("p1")?.deletedAt).toBe(AT);
    expect(change("ana", "restore")).toBeNull();
    expect(group.state("bo").task.get("p1")?.deletedAt).toBeNull();
    expect(change("ana", "purge")).toBeNull();
    for (const userId of ["ana", "bo"]) {
      expect(held(group.state(userId))).toStrictEqual([]);
      expect(group.state(userId).member.size).toBe(0);
    }
  });

  it("leaves the projects of a folder that is deleted for good", () => {
    const group = crew();
    group.run("ana", {
      id: nextId(),
      type: "purge",
      kind: "folder",
      entityId: "shelf",
    });
    expect(group.state("bo").folder.size).toBe(0);
    expect(group.state("bo").project.get("plan")?.folderId).toBeNull();
  });

  it("for one person takes it away and frees their tasks", () => {
    const group = crew();
    group.h.sharing.add("ana", "crew", "cy", "editor");
    group.update("ana", "p1", { assigneeId: "bo" });
    group.h.sharing.remove("bo", "crew", "bo");
    expect(held(group.state("bo"))).toStrictEqual([]);
    expect(group.state("bo").task.has("p1")).toBe(false);
    expect(group.state("cy").task.get("p1")?.assigneeId).toBeNull();
    group.h.sharing.removeUser("ana");
    expect([...group.state("cy").member.values()]).toStrictEqual([]);
    expect(held(group.state("cy"))).toContain("plan");
  });
});

describe("every copy of a team", () => {
  it("stays the same through a long run of random changes", () => {
    const group = crew();
    group.h.sharing.add("ana", "crew", "cy", "editor");
    for (const userId of ["ana", "bo", "cy"]) {
      group.put(userId, { kind: "project", value: project(`${userId}-own`) });
    }
    let seed = 7;
    const pick = <T>(items: readonly T[]): T => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return items[Math.floor((seed / 2_147_483_648) * items.length)] as T;
    };
    const teams = ["crew", null];
    for (let step = 0; step < 500; step++) {
      const userId = pick(["ana", "bo", "cy"]);
      const state = group.state(userId);
      const projectId = pick(
        [...state.project.values()].filter((p) => !p.isInbox),
      ).id;
      const taskId = pick([...state.task.keys(), "none"]);
      const actions = [
        () =>
          group.put(userId, { kind: "task", value: task(nextId(), projectId) }),
        () =>
          group.put(userId, {
            kind: "section",
            value: section(nextId(), projectId),
          }),
        () =>
          group.put(userId, {
            kind: "comment",
            value: comment(nextId(), taskId),
          }),
        () => group.update(userId, taskId, { projectId, sectionId: null }),
        () => group.update(userId, taskId, { assigneeId: pick(["ana", "bo"]) }),
        () =>
          group.run(
            userId,
            move(projectId, { teamId: pick(teams), folderId: null }),
          ),
        () => group.run(userId, move(projectId, { folderId: "shelf" })),
        () => group.run(userId, move(projectId, { order: pick(["B", "k"]) })),
        () => group.remove(userId, pick(["delete", "restore"]), "task", taskId),
        () =>
          group.remove(
            userId,
            pick(["delete", "restore"]),
            "project",
            projectId,
          ),
        () => group.remove(userId, "purge", "task", taskId),
      ];
      pick(actions)();
      const expected = shared(group.state("ana"));
      expect(shared(group.state("bo"))).toBe(expected);
      expect(shared(group.state("cy"))).toBe(expected);
    }
    const before = shared(group.state("bo"));
    group.h.workspace.invalidate();
    expect(shared(group.state("bo"))).toBe(before);
  });
});
