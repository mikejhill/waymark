/** @file Tests for moving and copying tasks, comments, and dates away from the user's device. */

import { QueryMatcher, QueryParser } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  addComment,
  addLabel,
  addProject,
  addTask,
  duplicateTask,
  editComment,
  lineContextFor,
  localDate,
  localMinutes,
  placeAt,
  queryContextFor,
  removeComment,
  setArchived,
  siblingsAt,
  timeZoneOf,
  toggleFavorite,
  withChange,
  type CommentOwner,
} from "../src/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace.ts";

/** A workspace with tasks in the Inbox, in order. */
function withTasks(...lines: readonly string[]): Workspace {
  const ws = new Workspace();
  for (const line of lines) {
    ws.run(addTask(ws.context(), ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

const INBOX_TOP = { projectId: "inbox", sectionId: null, parentId: null };

/** The titles at the top of the Inbox, in order. */
function titles(ws: Workspace): string[] {
  return siblingsAt(ws.context(), INBOX_TOP, "").map(({ title }) => title);
}

describe("placeAt", () => {
  it("puts a task before a sibling, or last when the sibling is unknown", () => {
    const ws = withTasks("A", "B", "C");
    ws.run(placeAt(ws.context(), ws.task("C"), INBOX_TOP, ws.task("A").id));
    expect(titles(ws)).toStrictEqual(["C", "A", "B"]);
    ws.run(placeAt(ws.context(), ws.task("C"), INBOX_TOP, "gone"));
    expect(titles(ws)).toStrictEqual(["A", "B", "C"]);
  });

  it("takes sub-tasks along to another project", () => {
    const ws = withTasks("Pack");
    ws.run(
      addTask(ws.context(), ws.draft("Socks"), NO_DEFAULTS, {
        parentId: ws.task("Pack").id,
      }),
    );
    ws.run(addProject(ws.context(), "Trip", null));
    const projectId = ws.projectId("Trip");
    ws.run(
      placeAt(
        ws.context(),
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
    const ws = withTasks("A", "B");
    const a = ws.task("A");
    ws.run(
      addTask(ws.context(), ws.draft("Part"), NO_DEFAULTS, { parentId: a.id }),
    );
    ws.run(duplicateTask(ws.context(), a));
    expect(titles(ws)).toStrictEqual(["A", "A", "B"]);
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
    ws.run(addProject(ws.context(), "Trip", null));
    ws.run(addLabel(ws.context(), "bag"));
    const id = ws.projectId("Trip");
    const trip = (): unknown => ws.state.project.get(id);
    ws.run(toggleFavorite(ws.context(), "project", id));
    ws.run(setArchived(ws.context(), id, true));
    expect(trip()).toMatchObject({
      favorite: true,
      archivedAt: ws.now.toISOString(),
    });
    ws.run(toggleFavorite(ws.context(), "project", id));
    ws.run(setArchived(ws.context(), id, false));
    expect(trip()).toMatchObject({ favorite: false, archivedAt: null });
  });
});

describe("comments", () => {
  it("are added, changed, searched, and removed", () => {
    const ws = withTasks("Fix gate", "Paint");
    const owner: CommentOwner = { kind: "task", id: ws.task("Fix gate").id };
    const only = (): NonNullable<ReturnType<typeof ws.state.comment.get>> => {
      const [comment] = [...ws.state.comment.values()];
      if (comment === undefined) {
        throw new Error("No comment");
      }
      return comment;
    };
    expect(addComment(ws.context(), owner, "  ", [])).toStrictEqual([]);
    ws.run(addComment(ws.context(), owner, " Hinge ", []));
    expect(editComment(ws.context(), only(), "Hinge")).toStrictEqual([]);
    expect(editComment(ws.context(), only(), " ")).toStrictEqual([]);
    ws.run(editComment(ws.context(), only(), "Latch"));
    const found = (): string[] => {
      const context = queryContextFor(ws.state, ws.now);
      const [node] = QueryParser.parse(
        "search: latch",
        lineContextFor(ws.state, ws.now),
      );
      return [...ws.state.task.values()]
        .filter(
          (task) =>
            node !== undefined && QueryMatcher.matches(task, node, context),
        )
        .map(({ title }) => title);
    };
    expect(found()).toStrictEqual(["Fix gate"]);
    ws.run(removeComment(ws.context(), only()));
    expect(found()).toStrictEqual([]);
  });

  it("can be on a project", () => {
    const ws = new Workspace();
    ws.run(
      addComment(ws.context(), { kind: "project", id: "inbox" }, "Hi", []),
    );
    expect([...ws.state.comment.values()]).toMatchObject([
      { projectId: "inbox", taskId: null },
    ]);
  });
});

describe("dates in a time zone", () => {
  it("are in UTC when the zone is not known", () => {
    const { state } = new Workspace();
    expect(timeZoneOf(state).name).toBe("UTC");
    const unknown = withChange(state, {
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
    expect(timeZoneOf(unknown).name).toBe("UTC");
  });

  it("are the ones where the user is, not the device's", () => {
    const at = new Date("2026-12-17T09:00:00Z");
    const ws = new Workspace();
    ws.state = withChange(ws.state, {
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
    expect(localDate(ws.state, at)).toStrictEqual({
      year: 2026,
      month: 12,
      day: 16,
    });
    expect(localMinutes(ws.state, at)).toBe(23 * 60);
    expect(lineContextFor(ws.state, at)).toMatchObject({
      today: { day: 16 },
      nowMinutes: 1380,
    });
    expect(queryContextFor(ws.state, at).today.day).toBe(16);
  });
});
