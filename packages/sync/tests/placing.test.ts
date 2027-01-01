/** @file Tests for moving and copying tasks, comments, and dates away from the user's device. */

import { QueryMatcher, QueryParser } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommentActions,
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  ReadingContexts,
  Placing,
  AccountSettings,
  EntityActions,
  WorkspaceStates,
  type CommentOwner,
} from "../src/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace.ts";

const INBOX_TOP = { projectId: "inbox", sectionId: null, parentId: null };

/** Makes a workspace with tasks, and reads their order. */
class Placed {
  /** A workspace with tasks in the Inbox, in order. */
  static withTasks(...lines: readonly string[]): Workspace {
    const ws = new Workspace();
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    return ws;
  }

  /** The titles at the top of the Inbox, in order. */
  static titles(ws: Workspace): string[] {
    return new Placing(ws.context())
      .siblingsAt(INBOX_TOP, "")
      .map(({ title }) => title);
  }
}

describe("a new task below another", () => {
  /** Add a line right after a task. */
  const addAfter = (ws: Workspace, title: string, line: string): void => {
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS, {
        afterId: ws.task(title).id,
      }),
    );
  };

  it("comes right after it, and after the last of them", () => {
    const ws = Placed.withTasks("A", "B");
    addAfter(ws, "A", "A1");
    addAfter(ws, "A1", "A2");
    addAfter(ws, "B", "C");
    expect(Placed.titles(ws)).toStrictEqual(["A", "A1", "A2", "B", "C"]);
  });

  it("finds room between two that have the same key", () => {
    const ws = Placed.withTasks("A", "B");
    ws.run(
      new TaskActions(ws.context()).update(ws.task("B"), {
        order: ws.task("A").order,
      }),
    );
    const [first = "", second = ""] = Placed.titles(ws);
    addAfter(ws, first, "New");
    expect(Placed.titles(ws)).toStrictEqual([first, "New", second]);
  });

  it("is last where its line says another place", () => {
    const ws = Placed.withTasks("A", "B");
    ws.run(new ProjectActions(ws.context()).add("Work", null));
    addAfter(ws, "A", "Elsewhere #Work");
    expect(Placed.titles(ws)).toStrictEqual(["A", "B"]);
    expect(ws.task("Elsewhere").projectId).toBe(ws.projectId("Work"));
  });
});

describe("placeAt", () => {
  it("puts a task before a sibling, or last when the sibling is unknown", () => {
    const ws = Placed.withTasks("A", "B", "C");
    ws.run(
      new Placing(ws.context()).placeAt(
        ws.task("C"),
        INBOX_TOP,
        ws.task("A").id,
      ),
    );
    expect(Placed.titles(ws)).toStrictEqual(["C", "A", "B"]);
    ws.run(new Placing(ws.context()).placeAt(ws.task("C"), INBOX_TOP, "gone"));
    expect(Placed.titles(ws)).toStrictEqual(["A", "B", "C"]);
  });

  it("takes sub-tasks along to another project", () => {
    const ws = Placed.withTasks("Pack");
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Socks"), NO_DEFAULTS, {
        parentId: ws.task("Pack").id,
      }),
    );
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    const projectId = ws.projectId("Trip");
    ws.run(
      new Placing(ws.context()).placeAt(
        ws.task("Pack"),
        { projectId, sectionId: null, parentId: null },
        null,
      ),
    );
    expect(ws.task("Socks")).toMatchObject({
      projectId,
      parentId: ws.task("Pack").id,
    });
  });
});

describe("duplicateTask", () => {
  it("puts the copy right below, with its own sub-tasks", () => {
    const ws = Placed.withTasks("A", "B");
    const a = ws.task("A");
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Part"), NO_DEFAULTS, {
        parentId: a.id,
      }),
    );
    ws.run(new TaskActions(ws.context()).duplicate(a));
    expect(Placed.titles(ws)).toStrictEqual(["A", "A", "B"]);
    const parents = [...ws.state.task.values()]
      .filter(({ title }) => title === "Part")
      .map(({ parentId }) => parentId);
    expect(parents).toHaveLength(2);
    expect(new Set(parents).size).toBe(2);
  });
});

describe("marks on projects and labels", () => {
  it("turn favorites on and off, and archive and bring back", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    ws.run(new LabelNames(ws.context()).add("bag"));
    const id = ws.projectId("Trip");
    const trip = (): unknown => ws.state.project.get(id);
    ws.run(new EntityActions(ws.context()).toggleFavorite("project", id));
    ws.run(new ProjectActions(ws.context()).setArchived(id, true));
    expect(trip()).toMatchObject({
      favorite: true,
      archivedAt: ws.now.toISOString(),
    });
    ws.run(new EntityActions(ws.context()).toggleFavorite("project", id));
    ws.run(new ProjectActions(ws.context()).setArchived(id, false));
    expect(trip()).toMatchObject({ favorite: false, archivedAt: null });
  });
});

describe("comments", () => {
  it("are added, changed, searched, and removed", () => {
    const ws = Placed.withTasks("Fix gate", "Paint");
    const owner: CommentOwner = { kind: "task", id: ws.task("Fix gate").id };
    const only = (): NonNullable<ReturnType<typeof ws.state.comment.get>> => {
      const [comment] = [...ws.state.comment.values()];
      if (comment === undefined) {
        throw new Error("No comment");
      }
      return comment;
    };
    expect(new CommentActions(ws.context()).add(owner, "  ", [])).toStrictEqual(
      [],
    );
    ws.run(new CommentActions(ws.context()).add(owner, " Hinge ", []));
    expect(
      new CommentActions(ws.context()).edit(only(), "Hinge"),
    ).toStrictEqual([]);
    expect(new CommentActions(ws.context()).edit(only(), " ")).toStrictEqual(
      [],
    );
    ws.run(new CommentActions(ws.context()).edit(only(), "Latch"));
    const found = (): string[] => {
      const context = new ReadingContexts(ws.state).forQuery(ws.now);
      const [node] = QueryParser.parse(
        "search: latch",
        new ReadingContexts(ws.state).forLine(ws.now),
      );
      return [...ws.state.task.values()]
        .filter(
          (task) =>
            node !== undefined && QueryMatcher.matches(task, node, context),
        )
        .map(({ title }) => title);
    };
    expect(found()).toStrictEqual(["Fix gate"]);
    ws.run(new CommentActions(ws.context()).remove(only()));
    expect(found()).toStrictEqual([]);
  });

  it("can be on a project", () => {
    const ws = new Workspace();
    ws.run(
      new CommentActions(ws.context()).add(
        { kind: "project", id: "inbox" },
        "Hi",
        [],
      ),
    );
    expect([...ws.state.comment.values()]).toMatchObject([
      { projectId: "inbox", taskId: null },
    ]);
  });
});

describe("dates in a time zone", () => {
  it("are in UTC when the zone is not known", () => {
    const { state } = new Workspace();
    expect(new AccountSettings(state).timeZone().name).toBe("UTC");
    const unknown = WorkspaceStates.withChange(state, {
      kind: "setting",
      id: "timeZone",
      entity: {
        id: "timeZone",
        value: "Mars/Olympus",
        createdAt: "2026-12-17T08:00:00.000Z",
        updatedAt: "2026-12-17T08:00:00.000Z",
        deletedAt: null,
      },
    });
    expect(new AccountSettings(unknown).timeZone().name).toBe("UTC");
  });

  it("are the ones where the user is, not the device's", () => {
    const at = new Date("2026-12-17T09:00:00Z");
    const ws = new Workspace();
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "setting",
      id: "timeZone",
      entity: {
        id: "timeZone",
        value: "Pacific/Honolulu",
        createdAt: "2026-12-17T08:00:00.000Z",
        updatedAt: "2026-12-17T08:00:00.000Z",
        deletedAt: null,
      },
    });
    expect(new ReadingContexts(ws.state).localDate(at)).toStrictEqual({
      year: 2026,
      month: 12,
      day: 16,
    });
    expect(new ReadingContexts(ws.state).localMinutes(at)).toBe(23 * 60);
    expect(new ReadingContexts(ws.state).forLine(at)).toMatchObject({
      today: { day: 16 },
      nowMinutes: 1380,
    });
    expect(new ReadingContexts(ws.state).forQuery(at).today.day).toBe(16);
  });
});
