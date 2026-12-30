/** @file Tests for the open export format: what it holds, and what adding it to a workspace does. */

import type {
  Comment,
  Member,
  Notification,
  SavedView,
  Task,
  Template,
} from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  Archives,
  ARCHIVE_VERSION,
  Importer,
  Validator,
  WorkspaceStates,
  type Archive,
  type Command,
  type EntityKind,
  type ImportPlan,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T0, T1 } from "./fixtures.ts";

const BASE = { createdAt: T0, updatedAt: T0, deletedAt: null };

/** The user whose workspace is exported; the fixtures call them `me`. */
const USER = { id: "me", name: "Mika" };

describe("a round trip", () => {
  it("keeps every kind, the trash included", () => {
    const state = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "trip", name: "Trip" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "pack", title: "pack", projectId: "trip" }),
      }),
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "task",
        entityId: "pack",
      },
    ]);
    expect(Moving.archived(state).entities).toStrictEqual(
      Archives.entitiesOf(state),
    );
    expect(Moving.archived(state).entities.task.at(-1)?.deletedAt).toBe(T1);
  });
});

describe("importing", () => {
  it("takes its ids from a source that keeps count itself", () => {
    const state = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "trip", name: "Trip" }),
      }),
    ]);
    const { changes } = Importer.plan(
      Sample.seeded(),
      Moving.archived(state),
      new CountingIds(),
    );
    const ids = changes.map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith("counted"))).toBe(true);
  });

  it("leaves out the trash and whatever was in it", () => {
    const start = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "trip", name: "Trip" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "pack", title: "pack", projectId: "trip" }),
      }),
    ]);
    const { state } = CommandRunner.applyTo(start, {
      id: Sample.nextId(),
      type: "delete",
      at: T1,
      kind: "project",
      entityId: "trip",
    });
    const before = Sample.seeded();
    const after = Moving.imported(before, Moving.archived(state));
    expect(
      Moving.added(before, after, "project").map(({ name }) => name),
    ).not.toContain("Trip");
    expect(
      Moving.added(before, after, "task").map(({ title }) => title),
    ).not.toContain("pack");
  });

  it("puts what was in the Inbox after what is in this one", () => {
    const state = Moving.built([
      Sample.put({
        kind: "section",
        value: Sample.section({
          id: "later",
          name: "Later",
          projectId: Moving.inboxId(Sample.seeded()),
        }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "milk",
          title: "milk",
          projectId: Moving.inboxId(Sample.seeded()),
          order: "A",
        }),
      }),
    ]);
    const after = Moving.imported(state, Moving.archived(state));
    const inbox = Moving.inboxId(state);
    const [oldTask, newTask] = [...after.task.values()]
      .filter(({ title }) => title === "milk")
      .sort((a, b) => (a.order < b.order ? -1 : 1));
    expect(oldTask?.id).toBe("milk");
    expect(newTask?.projectId).toBe(inbox);
    const newSection = Moving.added(state, after, "section").find(
      ({ name }) => name === "Later",
    );
    expect(newSection?.projectId).toBe(inbox);
    expect((newSection?.order ?? "") > "V").toBe(true);
  });

  it("makes labels with one name into one", () => {
    const old = Moving.built([
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "a", name: "Errands" }),
      }),
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "b", name: "calm" }),
      }),
    ]);
    const state = Moving.built([
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "mine", name: "errands" }),
      }),
    ]);
    const after = Moving.imported(state, Moving.archived(old));
    const names = Moving.added(state, after, "label").map(({ name }) => name);
    expect(names).toContain("calm");
    expect(names).not.toContain("Errands");
  });

  it("brings teams along, owned by whoever imports them", () => {
    let old = Moving.built([
      Sample.put({ kind: "team", value: Sample.team() }),
      Sample.put({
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
      Sample.put({
        kind: "project",
        value: Sample.project({
          id: "plan",
          name: "Plan",
          teamId: "team1",
          folderId: "shelf",
        }),
      }),
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "shared", name: "shared", teamId: "team1" }),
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
    old = WorkspaceStates.withChange(old, {
      kind: "member",
      id: entity.id,
      entity,
    });
    const before = Sample.seeded();
    const after = Moving.imported(before, Moving.archived(old));
    const [newTeam] = Moving.added(before, after, "team");
    const [shelf] = Moving.added(before, after, "folder");
    const plan = Moving.added(before, after, "project").find(
      ({ name }) => name === "Plan",
    );
    expect(shelf?.teamId).toBe(newTeam?.id);
    expect(plan).toMatchObject({ teamId: newTeam?.id, folderId: shelf?.id });
    expect(
      Moving.added(before, after, "label").find(({ name }) => name === "shared")
        ?.teamId,
    ).toBe(newTeam?.id);
    expect(after.member.size).toBe(0);
  });

  it("keeps only the importer's own assignments", () => {
    const assigned = (id: string, assigneeId: string): Task =>
      Sample.task({ id, title: id, projectId: "plan", assigneeId });
    let old = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "plan", name: "Plan" }),
      }),
    ]);
    for (const entity of [assigned("mine", "me"), assigned("theirs", "bo")]) {
      old = WorkspaceStates.withChange(old, {
        kind: "task",
        id: entity.id,
        entity,
      });
    }
    const before = { ...Sample.seeded(), userId: "you" };
    const tasks = Moving.added(
      before,
      Moving.imported(before, Moving.archived(old)),
      "task",
    );
    const who = new Map(tasks.map((item) => [item.title, item.assigneeId]));
    expect([who.get("mine"), who.get("theirs")]).toStrictEqual(["you", null]);
  });

  it("keeps the display options and settings already chosen here", () => {
    const display = (id: string, sorting: "name" | "priority"): Command =>
      Sample.put({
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
      Sample.put({
        kind: "setting",
        value: { ...BASE, id: "homeView", value },
      });
    const old = Moving.built([display("today", "name"), home("#/upcoming")]);
    const state = Moving.built([display("today", "priority"), home("#/today")]);
    const after = Moving.imported(state, Moving.archived(old));
    expect(after.display.get("today")?.sorting).toBe("priority");
    expect(after.setting.get("homeView")?.value).toBe("#/today");
    const fresh = Moving.imported(Sample.seeded(), Moving.archived(old));
    expect(fresh.display.get("today")?.sorting).toBe("name");
    expect(fresh.setting.get("homeView")?.value).toBe("#/upcoming");
  });

  it("keeps the count of what was done, without projects that are gone", () => {
    const { completions } = Moving.planned(
      Sample.seeded(),
      Moving.archived(Sample.seeded(), {
        completions: [{ day: "2026-12-01", projectId: "gone", count: 3 }],
      }),
    );
    expect(completions).toStrictEqual([
      { day: "2026-12-01", projectId: null, count: 3 },
    ]);
  });

  it("tells things of different kinds with one id apart", () => {
    const inbox = Moving.inboxId(Sample.seeded());
    const old = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "same", name: "Trip" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: inbox, title: "pack", projectId: inbox }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "same", title: "hat", projectId: "same" }),
      }),
    ]);
    const before = Sample.seeded();
    const after = Moving.imported(before, Moving.archived(old));
    const tasks = Moving.added(before, after, "task");
    const trip = Moving.added(before, after, "project").find(
      ({ name }) => name === "Trip",
    );
    expect(tasks.find(({ title }) => title === "pack")?.projectId).toBe(inbox);
    expect(tasks.find(({ title }) => title === "hat")?.projectId).toBe(
      trip?.id,
    );
  });

  it("turns down two things of one kind with the same id", () => {
    const archive = Moving.archived(Sample.seeded());
    const [first] = archive.entities.project;
    const twice = {
      ...archive,
      entities: { ...archive.entities, project: [first, first] },
    };
    expect(Archives.schema.safeParse(twice).error?.issues[0]).toMatchObject({
      path: ["entities", "project"],
      message: "two have the same id",
    });
  });

  it("keeps tasks whose project is missing in the Inbox, and counts what has no place", () => {
    const archive = Moving.archived(Sample.seeded());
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
        section: [Sample.section({ id: "s", name: "S", projectId: "nowhere" })],
        task: [
          Sample.task({
            id: "a",
            title: "a",
            projectId: "nowhere",
            sectionId: "s",
          }),
          Sample.task({
            id: "b",
            title: "b",
            projectId: "nowhere",
            parentId: "a",
          }),
          Sample.task({ id: "c", title: "c", parentId: "a" }),
        ],
        comment: [comment],
      },
    };
    const before = Sample.seeded();
    const after = Moving.imported(before, lost);
    const tasks = new Map(
      Moving.added(before, after, "task").map((item) => [item.title, item]),
    );
    const inbox = Moving.inboxId(before);
    expect(tasks.get("a")).toMatchObject({ projectId: inbox, sectionId: null });
    expect(tasks.get("b")?.parentId).toBe(tasks.get("a")?.id);
    expect(tasks.has("c")).toBe(true);
    expect(Moving.planned(before, lost).skipped).toBe(2);
  });

  it("goes on in a second comment when a writer's name makes one too long", () => {
    const start = Moving.built([
      Sample.put({ kind: "task", value: Sample.task({ id: "t", title: "t" }) }),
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
        WorkspaceStates.withChange(state, {
          kind: "comment",
          id: entity.id,
          entity,
        }),
      start,
    );
    const after = Moving.imported(Sample.seeded(), Moving.archived(old));
    const bodies = [...after.comment.values()]
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .map(({ body }) => body);
    expect(bodies).toHaveLength(3);
    expect(bodies.join(" ")).toBe(
      `**Someone else:** ${comment.body} **Someone else:** Yes`,
    );
  });
});

/** Moves workspaces through archives, and makes what they hold. */
class Moving {
  /** Apply commands to the fixture workspace. */
  static built(commands: readonly Command[]): WorkspaceState {
    return commands.reduce(
      (state, command) => CommandRunner.applyTo(state, command).state,
      Sample.seeded(),
    );
  }

  /** A workspace as it looks after it was written to a file and read back. */
  static archived(state: WorkspaceState, more: Partial<Archive> = {}): Archive {
    const document = {
      format: "waymark",
      version: ARCHIVE_VERSION,
      exportedAt: T1,
      user: USER,
      entities: Archives.entitiesOf(state),
      ...more,
    };
    return Archives.schema.parse(JSON.parse(JSON.stringify(document)));
  }

  /** Plan an import with ids `new1`, `new2`, and so on. */
  static planned(
    state: WorkspaceState,
    archive: Archive,
    files = new Map<string, Comment["attachments"][number]>(),
  ): ImportPlan {
    let count = 0;
    return Importer.plan(state, archive, {
      newId: () => `new${String(++count)}`,
      files,
    });
  }

  /** The workspace after an import, which must keep every rule. */
  static imported(state: WorkspaceState, archive: Archive): WorkspaceState {
    const { changes } = Moving.planned(state, archive);
    const after = changes.reduce(
      (current, change) => WorkspaceStates.withChange(current, change),
      state,
    );
    new Validator(after).check(changes);
    return after;
  }

  /** The things of one kind that an import added. */
  static added<K extends EntityKind>(
    before: WorkspaceState,
    after: WorkspaceState,
    kind: K,
  ): WorkspaceState[K] extends ReadonlyMap<string, infer T> ? T[] : never {
    /** Entities of the kind that was asked for. */
    type Added =
      WorkspaceState[K] extends ReadonlyMap<string, infer T> ? T[] : never;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the kind names the map its entities come from
    return [...after[kind].values()].filter(
      ({ id }) => !before[kind].has(id),
    ) as Added;
  }

  /** Which project is the Inbox. */
  static inboxId(state: WorkspaceState): string {
    return [...state.project.values()].find(({ isInbox }) => isInbox)?.id ?? "";
  }

  /** A saved view with defaults. */
  static view(overrides: Partial<SavedView> = {}): SavedView {
    return {
      ...BASE,
      id: "v1",
      name: "Soon",
      query: "7 days",
      color: "teal",
      order: "V",
      favorite: false,
      ...overrides,
    };
  }

  /** A template with defaults. */
  static template(overrides: Partial<Template> = {}): Template {
    return {
      ...BASE,
      id: "k1",
      name: "Trip",
      order: "V",
      rows: [{ kind: "section", name: "Before" }],
      ...overrides,
    };
  }

  /** A comment on a task with defaults. */
  static comment(overrides: Partial<Comment> = {}): Comment {
    return {
      ...BASE,
      id: "n1",
      taskId: "t1",
      projectId: null,
      body: "Hello",
      attachments: [],
      ...overrides,
    };
  }

  /** A display setting that differs from the default by its sorting. */
  static display(id: string): Command {
    return Sample.put({
      kind: "display",
      value: {
        ...BASE,
        id,
        grouping: "none",
        sorting: "name",
        descending: false,
        showCompleted: false,
      },
    });
  }

  /** The names of things in the order they are shown, which no two may share. */
  static inOrder(
    items: Iterable<{
      readonly order: string;
      readonly name?: string;
      readonly title?: string;
    }>,
  ): (string | undefined)[] {
    const all = [...items];
    if (new Set(all.map(({ order }) => order)).size !== all.length) {
      throw new Error("Two things share a place");
    }
    return all
      .sort((a, b) => (a.order < b.order ? -1 : 1))
      .map(({ name, title }) => name ?? title);
  }
}

describe("what an export holds", () => {
  it("has views, templates, people, and news too", () => {
    const person: Member = {
      ...BASE,
      id: "m1",
      projectId: "p1",
      userId: "me",
      name: "Mika",
      role: "owner",
    };
    const news: Notification = {
      ...BASE,
      id: "news",
      taskId: null,
      title: "3 tasks today",
      at: T0,
      readAt: null,
      snoozedUntil: null,
    };
    const state = [
      { kind: "view", id: "v1", entity: Moving.view() } as const,
      { kind: "template", id: "k1", entity: Moving.template() } as const,
      { kind: "member", id: "m1", entity: person } as const,
      { kind: "notification", id: "news", entity: news } as const,
    ].reduce<WorkspaceState>(
      (current, change) => WorkspaceStates.withChange(current, change),
      Sample.seeded(),
    );
    expect(Moving.archived(state).entities).toMatchObject({
      view: [Moving.view()],
      template: [Moving.template()],
      member: [person],
      notification: [news],
    });
  });

  it("leaves out a setting that this version does not know", () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a setting from a later version
    const entity = { ...BASE, id: "unheardOf", value: "x" } as never;
    const state = WorkspaceStates.withChange(Sample.seeded(), {
      kind: "setting",
      id: "unheardOf",
      entity,
    });
    expect(Archives.entitiesOf(state).setting).toStrictEqual([]);
  });

  it("counts up to a million completions", () => {
    const day = { day: "2026-12-01", projectId: null, count: 10_000 };
    const full = Array.from({ length: 100 }, () => day);
    const read = (completions: Archive["completions"]): boolean =>
      Archives.schema.safeParse({
        ...Moving.archived(Sample.seeded()),
        completions,
      }).success;
    expect(read(full)).toBe(true);
    expect(read([...full, { ...day, count: 1 }])).toBe(false);
  });
});

describe("where imported things go", () => {
  it("puts them after the user's own, in the order they had", () => {
    const listed = (names: readonly string[]): Command[] =>
      // Neither the order they are made in nor the alphabet is the one they are shown in.
      [2, 0, 1].flatMap((place) => {
        const name = names[place] ?? "";
        const order = "cks"[place] ?? "";
        const value = { id: name, name, order };
        return [
          Sample.put({ kind: "project", value: Sample.project(value) }),
          Sample.put({ kind: "label", value: Sample.label(value) }),
          Sample.put({ kind: "view", value: Moving.view(value) }),
          Sample.put({ kind: "template", value: Moving.template(value) }),
          Sample.put({ kind: "team", value: Sample.team(value) }),
          Sample.put({
            kind: "task",
            value: Sample.task({ id: name, title: name, order }),
          }),
          Sample.put({
            kind: "section",
            value: Sample.section({
              ...value,
              projectId: Moving.inboxId(Sample.seeded()),
            }),
          }),
        ];
      });
    const after = Moving.imported(
      Moving.built(listed(["b", "c", "a"])),
      Moving.archived(Moving.built(listed(["z", "x", "y"]))),
    );
    const all = ["b", "c", "a", "z", "x", "y"];
    // Both workspaces have a project named Home.
    expect(
      Moving.inOrder(
        [...after.project.values()].filter(({ name }) => name.length === 1),
      ),
    ).toStrictEqual(all);
    expect(Moving.inOrder(after.label.values())).toStrictEqual(all);
    expect(Moving.inOrder(after.view.values())).toStrictEqual(all);
    expect(Moving.inOrder(after.template.values())).toStrictEqual(all);
    expect(Moving.inOrder(after.team.values())).toStrictEqual(all);
    expect(Moving.inOrder(after.task.values())).toStrictEqual(all);
    expect(
      Moving.inOrder(
        [...after.section.values()].filter(
          ({ projectId }) => projectId === Moving.inboxId(after),
        ),
      ),
    ).toStrictEqual(all);
  });

  it("leaves the order inside a project, a section, and a task alone", () => {
    const old = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({
          id: "sub",
          name: "Sub",
          parentId: "p1",
          order: "c",
        }),
      }),
      Sample.put({
        kind: "section",
        value: Sample.section({ id: "in", projectId: "inbox", name: "In" }),
      }),
      ...[
        Sample.task({
          id: "a",
          title: "in project",
          projectId: "p1",
          order: "c",
        }),
        Sample.task({
          id: "b",
          title: "in section",
          sectionId: "in",
          order: "d",
        }),
        Sample.task({ id: "top", title: "top" }),
        Sample.task({ id: "c", title: "in task", parentId: "top", order: "e" }),
      ].map((value) => Sample.put({ kind: "task", value })),
    ]);
    const before = Moving.built([
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "z", title: "z", order: "x" }),
      }),
    ]);
    const after = Moving.imported(before, Moving.archived(old));
    const orders = new Map(
      [
        ...Moving.added(before, after, "task"),
        ...Moving.added(before, after, "project").map((item) => ({
          title: item.name,
          order: item.order,
        })),
        ...Moving.added(before, after, "section").map((item) => ({
          title: item.name,
          order: item.order,
        })),
      ].map(({ title, order }) => [title, order]),
    );
    expect(orders.get("in project")).toBe("c");
    expect(orders.get("in section")).toBe("d");
    expect(orders.get("in task")).toBe("e");
    expect(orders.get("Sub")).toBe("c");
    // The section of the imported Home, which is not in the Inbox.
    expect(orders.get("Errands")).toBe("V");
    expect((orders.get("top") ?? "") > "x").toBe(true);
  });

  it("points sections, tasks, and sub-projects at the new ones", () => {
    const old = Moving.built([
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "sub", name: "Sub", parentId: "p1" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "a",
          title: "a",
          projectId: "p1",
          sectionId: "s1",
        }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "b",
          title: "b",
          projectId: "p1",
          parentId: "a",
        }),
      }),
    ]);
    const before = Sample.seeded();
    const after = Moving.imported(before, Moving.archived(old));
    const home = Moving.added(before, after, "project").find(
      ({ name }) => name === "Home",
    );
    const sub = Moving.added(before, after, "project").find(
      ({ name }) => name === "Sub",
    );
    const [errands] = Moving.added(before, after, "section");
    const tasks = Moving.added(before, after, "task");
    const a = tasks.find(({ title }) => title === "a");
    const b = tasks.find(({ title }) => title === "b");
    expect(home?.id).not.toBe("p1");
    expect(sub?.parentId).toBe(home?.id);
    expect(errands?.projectId).toBe(home?.id);
    expect(a).toMatchObject({ projectId: home?.id, sectionId: errands?.id });
    expect(b?.parentId).toBe(a?.id);
  });

  it("does not make a label into a team's or a deleted one of that name", () => {
    const old = Moving.built([
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "a", name: "calm" }),
      }),
    ]);
    const state = Moving.built([
      Sample.put({ kind: "team", value: Sample.team() }),
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "theirs", name: "calm", teamId: "team1" }),
      }),
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "gone", name: "calm" }),
      }),
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "label",
        entityId: "gone",
      },
    ]);
    const after = Moving.imported(state, Moving.archived(old));
    expect(Moving.added(state, after, "label")).toMatchObject([
      { name: "calm", deletedAt: null },
    ]);
  });
});

describe("imported settings", () => {
  it("points display options and the first view at the new project", () => {
    const old = Moving.built([
      Moving.display("project/p1"),
      Moving.display("project/gone"),
      Sample.put({
        kind: "setting",
        value: { ...BASE, id: "homeView", value: "#/project/p1" },
      }),
    ]);
    const before = Sample.seeded();
    const after = Moving.imported(before, Moving.archived(old));
    const [home] = Moving.added(before, after, "project");
    const id = `project/${home?.id ?? ""}`;
    expect([...after.display.values()]).toMatchObject([
      { id, sorting: "name" },
    ]);
    expect(after.setting.get("homeView")?.value).toBe(
      `#/project/${home?.id ?? ""}`,
    );
  });

  it("takes neither where email goes, today's focus, nor a first view outside the app", () => {
    const archive = Moving.archived(Sample.seeded());
    const setting: Archive["entities"]["setting"] = [
      { ...BASE, id: "homeView", value: "https://example.com" },
      { ...BASE, id: "email", value: "other@example.com" },
      { ...BASE, id: "focus", value: '{"day":"2026-12-17","marks":[]}' },
      { ...BASE, id: "theme", value: "dark" },
    ];
    const { changes } = Moving.planned(Sample.seeded(), {
      ...archive,
      entities: { ...archive.entities, setting },
    });
    expect(
      changes.flatMap(({ kind, id }) => (kind === "setting" ? [id] : [])),
    ).toStrictEqual(["theme"]);
  });
});

describe("imported comments", () => {
  /** An export of one task with comments on it, and of Bo, who is in Home. */
  function discussed(...written: readonly Comment[]): Archive {
    const bo: Member = {
      ...BASE,
      id: "m",
      projectId: "p1",
      userId: "bo",
      name: "Bo",
      role: "editor",
    };
    const start = WorkspaceStates.withChange(
      Moving.built([
        Sample.put({ kind: "task", value: Sample.task({ projectId: "p1" }) }),
      ]),
      { kind: "member", id: "m", entity: bo },
    );
    return Moving.archived(
      written.reduce(
        (state, entity) =>
          WorkspaceStates.withChange(state, {
            kind: "comment",
            id: entity.id,
            entity,
          }),
        start,
      ),
    );
  }

  /** What the plan adds as comments. */
  function comments({ changes }: ImportPlan): Comment[] {
    return changes.flatMap((change) =>
      change.kind === "comment" && change.entity !== null
        ? [change.entity]
        : [],
    );
  }

  it("say who wrote them, unless it was the user", () => {
    const plan = Moving.planned(
      { ...Sample.seeded(), userId: "you" },
      discussed(
        Moving.comment({ id: "1", authorId: "bo", body: "Bo's" }),
        Moving.comment({ id: "2", authorId: "me", body: "mine" }),
        Moving.comment({ id: "3", body: "older" }),
        Moving.comment({ id: "4", authorId: "cy", body: "Cy's" }),
      ),
    );
    const found = comments(plan);
    expect(found.map(({ body }) => body).sort()).toStrictEqual([
      "**Bo:** Bo's",
      "**Someone else:** Cy's",
      "mine",
      "older",
    ]);
    expect(new Set(found.map(({ authorId }) => authorId))).toStrictEqual(
      new Set(["you"]),
    );
  });

  it("keep the files that came along, and count the others", () => {
    const file = (id: string): Comment["attachments"][number] => ({
      id,
      name: `${id}.txt`,
      type: "text/plain",
      size: 1,
    });
    const stored = file("stored");
    const plan = Moving.planned(
      Sample.seeded(),
      discussed(
        Moving.comment({ id: "1", body: "all", attachments: [file("a")] }),
        Moving.comment({
          id: "2",
          body: "one",
          attachments: [file("a"), file("b")],
        }),
        Moving.comment({
          id: "3",
          body: "two",
          attachments: [file("b"), file("c")],
        }),
      ),
      new Map([["a", stored]]),
    );
    const found = new Map(
      comments(plan).map((item) => [item.body, item.attachments]),
    );
    expect(found).toStrictEqual(
      new Map([
        ["all", [stored]],
        ["one\n\n(1 attached file was not in the export.)", [stored]],
        ["two\n\n(2 attached files were not in the export.)", []],
      ]),
    );
  });

  it("stay on their task or project, with their time", () => {
    const old = Moving.built([
      Sample.put({ kind: "task", value: Sample.task({ id: "a", title: "a" }) }),
      Sample.put({ kind: "task", value: Sample.task({ id: "b", title: "b" }) }),
    ]);
    const archive = Moving.archived(
      [
        Moving.comment({ id: "1", taskId: "a", body: "on a" }),
        Moving.comment({ id: "2", taskId: "b", body: "on b", createdAt: T1 }),
        Moving.comment({
          id: "3",
          taskId: null,
          projectId: "p1",
          body: "on Home",
        }),
      ].reduce(
        (state, entity) =>
          WorkspaceStates.withChange(state, {
            kind: "comment",
            id: entity.id,
            entity,
          }),
        old,
      ),
    );
    const before = Sample.seeded();
    const after = Moving.imported(before, archive);
    const [home] = Moving.added(before, after, "project");
    const tasks = new Map(
      Moving.added(before, after, "task").map(({ title, id }) => [title, id]),
    );
    const found = (body: string): Comment | undefined =>
      [...after.comment.values()].find((item) => item.body === body);
    expect([home?.id, tasks.get("a"), tasks.get("b")]).not.toContain(undefined);
    expect(found("on a")).toMatchObject({
      taskId: tasks.get("a"),
      projectId: null,
      createdAt: T0,
    });
    expect(found("on b")).toMatchObject({
      taskId: tasks.get("b"),
      projectId: null,
      createdAt: T1,
    });
    expect(found("on Home")).toMatchObject({
      taskId: null,
      projectId: home?.id,
      createdAt: T0,
    });
  });
});

describe("what an import leaves out", () => {
  /** An export of the fixture workspace with some kinds replaced. */
  function holding(entities: Partial<Archive["entities"]>): Archive {
    const archive = Moving.archived(Sample.seeded());
    return { ...archive, entities: { ...archive.entities, ...entities } };
  }

  it("does not count or keep what is in a deleted project", () => {
    const archive = holding({
      project: [Sample.project({ id: "gone", name: "Gone", deletedAt: T1 })],
      section: [Sample.section({ id: "s", projectId: "gone" })],
      task: [Sample.task({ id: "t", projectId: "gone" })],
      comment: [Moving.comment({ id: "n", taskId: null, projectId: "gone" })],
    });
    const plan = Moving.planned(Sample.seeded(), archive);
    expect(plan.changes).toStrictEqual([]);
    expect(plan.skipped).toBe(0);
  });

  it("counts a folder and a comment whose team or project is missing", () => {
    const archive = holding({
      folder: [
        {
          ...BASE,
          id: "f",
          teamId: "nowhere",
          name: "Shelf",
          order: "V",
          collapsed: false,
        },
      ],
      comment: [
        Moving.comment({ id: "n", taskId: null, projectId: "nowhere" }),
      ],
    });
    const plan = Moving.planned(Sample.seeded(), archive);
    expect(plan.skipped).toBe(2);
    expect(
      plan.changes.filter(
        ({ kind }) => kind === "folder" || kind === "comment",
      ),
    ).toStrictEqual([]);
  });

  it("keeps a team's label apart from the user's own of that name", () => {
    const state = Moving.built([
      Sample.put({
        kind: "label",
        value: Sample.label({ id: "mine", name: "calm" }),
      }),
    ]);
    const archive = holding({
      team: [Sample.team()],
      label: [
        Sample.label({ id: "theirs", name: "calm", teamId: "team1" }),
        Sample.label({ id: "old", name: "calm", deletedAt: T1 }),
      ],
    });
    const after = Moving.imported(state, archive);
    const [crew] = Moving.added(state, after, "team");
    expect(Moving.added(state, after, "label")).toMatchObject([
      { name: "calm", teamId: crew?.id },
    ]);
  });

  it("takes a task out of a section or task of another project", () => {
    const archive = holding({
      project: [
        Sample.project({ id: "a", name: "A" }),
        Sample.project({ id: "b", name: "B" }),
      ],
      section: [Sample.section({ id: "s", projectId: "a" })],
      task: [
        Sample.task({ id: "top", title: "top", projectId: "a" }),
        Sample.task({
          id: "t",
          title: "stray",
          projectId: "b",
          sectionId: "s",
          parentId: "top",
        }),
      ],
    });
    const before = Sample.seeded();
    const after = Moving.imported(before, archive);
    const stray = Moving.added(before, after, "task").find(
      ({ title }) => title === "stray",
    );
    const own = Moving.added(before, after, "project").find(
      ({ name }) => name === "B",
    );
    expect(own).toBeDefined();
    expect(stray).toMatchObject({
      projectId: own?.id,
      sectionId: null,
      parentId: null,
    });
  });
});

/** Import options whose id source is a method that needs its object. */
class CountingIds {
  readonly files = new Map<string, Comment["attachments"][number]>();
  #count = 0;

  /** The next id. */
  newId(): string {
    this.#count += 1;
    return `counted${String(this.#count)}`;
  }
}
