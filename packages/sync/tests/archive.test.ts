/** @file Tests for the open export format: what it holds, and what adding it to a workspace does. */

import type { Comment, Member, Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  archiveEntities,
  archiveSchema,
  ARCHIVE_VERSION,
  planImport,
  validateChanges,
  withChange,
  type Archive,
  type Command,
  type EntityKind,
  type ImportPlan,
  type WorkspaceState,
} from "../src/index.js";
import {
  label,
  nextId,
  project,
  put,
  section,
  seeded,
  T0,
  T1,
  task,
  team,
} from "./fixtures.js";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

/** The user whose workspace is exported; the fixtures call them `me`. */
const USER = { id: "me", name: "Mika" };

/** Apply commands to the fixture workspace. */
function built(commands: readonly Command[]): WorkspaceState {
  return commands.reduce(
    (state, command) => applyCommand(state, command).state,
    seeded(),
  );
}

/** A workspace as it looks after it was written to a file and read back. */
function archived(state: WorkspaceState, more: Partial<Archive> = {}): Archive {
  const document = {
    format: "waymark",
    version: ARCHIVE_VERSION,
    exportedAt: T1,
    user: USER,
    entities: archiveEntities(state),
    ...more,
  };
  return archiveSchema.parse(JSON.parse(JSON.stringify(document)));
}

/** Plan an import with ids `new1`, `new2`, and so on. */
function planned(
  state: WorkspaceState,
  archive: Archive,
  files = new Map<string, Comment["attachments"][number]>(),
): ImportPlan {
  let count = 0;
  return planImport(state, archive, {
    newId: () => `new${String(++count)}`,
    files,
  });
}

/** The workspace after an import, which must keep every rule. */
function imported(state: WorkspaceState, archive: Archive): WorkspaceState {
  const { changes } = planned(state, archive);
  const after = changes.reduce(withChange, state);
  validateChanges(after, changes);
  return after;
}

/** The things of one kind that an import added. */
function added<K extends EntityKind>(
  before: WorkspaceState,
  after: WorkspaceState,
  kind: K,
): WorkspaceState[K] extends ReadonlyMap<string, infer T> ? T[] : never {
  /**
   *
   */
  type Added =
    WorkspaceState[K] extends ReadonlyMap<string, infer T> ? T[] : never;
  return [...after[kind].values()].filter(
    ({ id }) => !before[kind].has(id),
  ) as Added;
}

/** The Inbox's id. */
function inboxId(state: WorkspaceState): string {
  return [...state.project.values()].find(({ isInbox }) => isInbox)?.id ?? "";
}

describe("a round trip", () => {
  it("keeps every kind, the trash included", () => {
    const state = built([
      put({ kind: "project", value: project({ id: "trip", name: "Trip" }) }),
      put({
        kind: "task",
        value: task({ id: "pack", title: "pack", projectId: "trip" }),
      }),
      { id: nextId(), type: "delete", at: T1, kind: "task", entityId: "pack" },
    ]);
    expect(archived(state).entities).toEqual(archiveEntities(state));
    expect(archived(state).entities.task.at(-1)?.deletedAt).toBe(T1);
  });
});

describe("importing", () => {
  it("leaves out the trash and whatever was in it", () => {
    const start = built([
      put({ kind: "project", value: project({ id: "trip", name: "Trip" }) }),
      put({
        kind: "task",
        value: task({ id: "pack", title: "pack", projectId: "trip" }),
      }),
    ]);
    const { state } = applyCommand(start, {
      id: nextId(),
      type: "delete",
      at: T1,
      kind: "project",
      entityId: "trip",
    });
    const before = seeded();
    const after = imported(before, archived(state));
    expect(
      added(before, after, "project").map(({ name }) => name),
    ).not.toContain("Trip");
    expect(
      added(before, after, "task").map(({ title }) => title),
    ).not.toContain("pack");
  });

  it("puts what was in the Inbox after what is in this one", () => {
    const state = built([
      put({
        kind: "section",
        value: section({
          id: "later",
          name: "Later",
          projectId: inboxId(seeded()),
        }),
      }),
      put({
        kind: "task",
        value: task({
          id: "milk",
          title: "milk",
          projectId: inboxId(seeded()),
          order: "A",
        }),
      }),
    ]);
    const after = imported(state, archived(state));
    const inbox = inboxId(state);
    const [oldTask, newTask] = [...after.task.values()]
      .filter(({ title }) => title === "milk")
      .sort((a, b) => (a.order < b.order ? -1 : 1));
    expect(oldTask?.id).toBe("milk");
    expect(newTask?.projectId).toBe(inbox);
    const newSection = added(state, after, "section").find(
      ({ name }) => name === "Later",
    );
    expect(newSection?.projectId).toBe(inbox);
    expect((newSection?.order ?? "") > "V").toBe(true);
  });

  it("makes labels with one name into one", () => {
    const old = built([
      put({ kind: "label", value: label({ id: "a", name: "Errands" }) }),
      put({ kind: "label", value: label({ id: "b", name: "calm" }) }),
    ]);
    const state = built([
      put({ kind: "label", value: label({ id: "mine", name: "errands" }) }),
    ]);
    const after = imported(state, archived(old));
    const names = added(state, after, "label").map(({ name }) => name);
    expect(names).toContain("calm");
    expect(names).not.toContain("Errands");
  });

  it("brings teams along, owned by whoever imports them", () => {
    let old = built([
      put({ kind: "team", value: team() }),
      put({
        kind: "folder",
        value: {
          ...BASE,
          id: "shelf",
          teamId: "team1",
          name: "Shelf",
          order: "V",
          collapsed: false,
        },
      }),
      put({
        kind: "project",
        value: project({
          id: "plan",
          name: "Plan",
          teamId: "team1",
          folderId: "shelf",
        }),
      }),
      put({
        kind: "label",
        value: label({ id: "shared", name: "shared", teamId: "team1" }),
      }),
    ]);
    const entity: Member = {
      ...BASE,
      id: "m",
      projectId: "team1",
      userId: "bo",
      name: "Bo",
      role: "editor",
    };
    old = withChange(old, { kind: "member", id: entity.id, entity });
    const before = seeded();
    const after = imported(before, archived(old));
    const [newTeam] = added(before, after, "team");
    const [shelf] = added(before, after, "folder");
    const plan = added(before, after, "project").find(
      ({ name }) => name === "Plan",
    );
    expect(shelf?.teamId).toBe(newTeam?.id);
    expect(plan).toMatchObject({ teamId: newTeam?.id, folderId: shelf?.id });
    expect(
      added(before, after, "label").find(({ name }) => name === "shared")
        ?.teamId,
    ).toBe(newTeam?.id);
    expect(after.member.size).toBe(0);
  });

  it("keeps only the importer's own assignments", () => {
    const assigned = (id: string, assigneeId: string): Task =>
      task({ id, title: id, projectId: "plan", assigneeId });
    let old = built([
      put({ kind: "project", value: project({ id: "plan", name: "Plan" }) }),
    ]);
    for (const entity of [assigned("mine", "me"), assigned("theirs", "bo")]) {
      old = withChange(old, { kind: "task", id: entity.id, entity });
    }
    const before = { ...seeded(), userId: "you" };
    const tasks = added(before, imported(before, archived(old)), "task");
    const who = new Map(tasks.map((item) => [item.title, item.assigneeId]));
    expect([who.get("mine"), who.get("theirs")]).toEqual(["you", null]);
  });

  it("keeps the display options and settings already chosen here", () => {
    const display = (id: string, sorting: "name" | "priority"): Command =>
      put({
        kind: "display",
        value: {
          ...BASE,
          id,
          grouping: "none",
          sorting,
          descending: false,
          showCompleted: false,
        },
      });
    const home = (value: string): Command =>
      put({ kind: "setting", value: { ...BASE, id: "homeView", value } });
    const old = built([display("today", "name"), home("#/upcoming")]);
    const state = built([display("today", "priority"), home("#/today")]);
    const after = imported(state, archived(old));
    expect(after.display.get("today")?.sorting).toBe("priority");
    expect(after.setting.get("homeView")?.value).toBe("#/today");
    const fresh = imported(seeded(), archived(old));
    expect(fresh.display.get("today")?.sorting).toBe("name");
    expect(fresh.setting.get("homeView")?.value).toBe("#/upcoming");
  });

  it("keeps the count of what was done, without projects that are gone", () => {
    const { completions } = planned(
      seeded(),
      archived(seeded(), {
        completions: [{ day: "2026-12-01", projectId: "gone", count: 3 }],
      }),
    );
    expect(completions).toEqual([
      { day: "2026-12-01", projectId: null, count: 3 },
    ]);
  });

  it("tells things of different kinds with one id apart", () => {
    const inbox = inboxId(seeded());
    const old = built([
      put({
        kind: "project",
        value: project({ id: "same", name: "Trip" }),
      }),
      put({
        kind: "task",
        value: task({ id: inbox, title: "pack", projectId: inbox }),
      }),
      put({
        kind: "task",
        value: task({ id: "same", title: "hat", projectId: "same" }),
      }),
    ]);
    const before = seeded();
    const after = imported(before, archived(old));
    const tasks = added(before, after, "task");
    const trip = added(before, after, "project").find(
      ({ name }) => name === "Trip",
    );
    expect(tasks.find(({ title }) => title === "pack")?.projectId).toBe(inbox);
    expect(tasks.find(({ title }) => title === "hat")?.projectId).toBe(
      trip?.id,
    );
  });

  it("turns down two things of one kind with the same id", () => {
    const archive = archived(seeded());
    const [first] = archive.entities.project;
    const twice = {
      ...archive,
      entities: { ...archive.entities, project: [first, first] },
    };
    expect(archiveSchema.safeParse(twice).error?.issues[0]).toMatchObject({
      path: ["entities", "project"],
      message: "two have the same id",
    });
  });

  it("keeps tasks whose project is missing in the Inbox, and counts what has no place", () => {
    const archive = archived(seeded());
    const comment: Comment = {
      ...BASE,
      id: "lost",
      taskId: "nowhere",
      projectId: null,
      body: "Hello",
      attachments: [],
    };
    const lost = {
      ...archive,
      entities: {
        ...archive.entities,
        section: [section({ id: "s", name: "S", projectId: "nowhere" })],
        task: [
          task({ id: "a", title: "a", projectId: "nowhere", sectionId: "s" }),
          task({ id: "b", title: "b", projectId: "nowhere", parentId: "a" }),
          task({ id: "c", title: "c", parentId: "a" }),
        ],
        comment: [comment],
      },
    };
    const before = seeded();
    const after = imported(before, lost);
    const tasks = new Map(
      added(before, after, "task").map((item) => [item.title, item]),
    );
    const inbox = inboxId(before);
    expect(tasks.get("a")).toMatchObject({ projectId: inbox, sectionId: null });
    expect(tasks.get("b")?.parentId).toBe(tasks.get("a")?.id);
    expect(tasks.has("c")).toBe(true);
    expect(planned(before, lost).skipped).toBe(2);
  });

  it("goes on in a second comment when a writer's name makes one too long", () => {
    const start = built([
      put({ kind: "task", value: task({ id: "t", title: "t" }) }),
    ]);
    const comment: Comment = {
      ...BASE,
      id: "long",
      taskId: "t",
      projectId: null,
      body: "word ".repeat(2999).trim(),
      authorId: "robin",
      attachments: [],
    };
    const reply: Comment = { ...comment, id: "next", body: "Yes" };
    const old = [comment, reply].reduce(
      (state, entity) =>
        withChange(state, { kind: "comment", id: entity.id, entity }),
      start,
    );
    const after = imported(seeded(), archived(old));
    const bodies = [...after.comment.values()]
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .map(({ body }) => body);
    expect(bodies).toHaveLength(3);
    expect(bodies.join(" ")).toBe(
      `**Someone else:** ${comment.body} **Someone else:** Yes`,
    );
  });
});
