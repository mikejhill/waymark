/** @file Tests for comments: order, counts, edits, removal, and search over their text. */

import assert from "node:assert/strict";

import { describe, expect, it, vi } from "vitest";

import {
  CommentActions,
  ProjectActions,
  TaskLineActions,
  CommentLists,
  Attachments,
  ViewResolver,
  ReactionActions,
  EntityActions,
  type CommentOwner,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** A task to comment on, and files to attach. */
class Discussed {
  static readonly picture = {
    id: "f1",
    name: "gate.png",
    type: "image/png",
    size: 2048,
  };
  static readonly receipt = {
    id: "f/2",
    name: "receipt.pdf",
    type: "application/pdf",
    size: 3_500_000,
  };

  /** A workspace with a Fix gate task, and its owner. */
  static seeded(): { ws: Workspace; owner: CommentOwner } {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Fix gate"),
        Workspaces.noDefaults,
      ),
    );
    return { ws, owner: { kind: "task", id: ws.task("Fix gate").id } };
  }
}

describe("comments", () => {
  it("adds comments oldest first and skips empty ones", () => {
    const { ws, owner } = Discussed.seeded();
    ws.run(
      new CommentActions(ws.context()).add(owner, "  Hinge is bent  ", []),
    );
    const later = { ...ws.context(), now: new Date(ws.now.getTime() + 60_000) };
    ws.run(new CommentActions(later).add(owner, "", [Discussed.picture]));
    expect(
      new CommentActions(ws.context()).add(owner, "   ", []),
    ).toStrictEqual([]);
    expect(
      new CommentLists(ws.state)
        .on(owner)
        .map((c) => [c.body, c.attachments.length]),
    ).toStrictEqual([
      ["Hinge is bent", 0],
      ["", 1],
    ]);
    expect(new CommentLists(ws.state).counts().get(owner.id)).toBe(2);
  });

  it("orders comments made at the same moment by id", () => {
    const { ws, owner } = Discussed.seeded();
    ws.run([
      ...new CommentActions(ws.context()).add(owner, "first", []),
      ...new CommentActions(ws.context()).add(owner, "second", []),
    ]);
    const ids = new CommentLists(ws.state).on(owner).map((c) => c.id);
    expect(ids).toStrictEqual([...ids].sort());
  });

  it("edits text but never leaves a comment empty, and removes one for good", () => {
    const { ws, owner } = Discussed.seeded();
    ws.run(new CommentActions(ws.context()).add(owner, "Hinge", []));
    const comment = new CommentLists(ws.state).on(owner)[0];
    assert.ok(comment !== undefined, "No comment");
    expect(
      new CommentActions(ws.context()).edit(comment, "Hinge"),
    ).toStrictEqual([]);
    expect(new CommentActions(ws.context()).edit(comment, " ")).toStrictEqual(
      [],
    );
    ws.run(new CommentActions(ws.context()).edit(comment, "Hinge and latch"));
    expect(new CommentLists(ws.state).on(owner)[0]?.body).toBe(
      "Hinge and latch",
    );
    ws.run(new CommentActions(ws.context()).remove(comment));
    expect(new CommentLists(ws.state).on(owner)).toStrictEqual([]);
  });

  it("keeps project comments apart and hides comments of trashed tasks", () => {
    const { ws, owner } = Discussed.seeded();
    ws.run(new ProjectActions(ws.context()).add("Yard", null));
    const project: CommentOwner = { kind: "project", id: ws.projectId("Yard") };
    ws.run(new CommentActions(ws.context()).add(project, "Spring list", []));
    ws.run(new CommentActions(ws.context()).add(owner, "Hinge", []));
    expect(
      new CommentLists(ws.state).on(project).map((c) => c.body),
    ).toStrictEqual(["Spring list"]);
    ws.run(new EntityActions(ws.context()).trash("task", owner.id));
    expect(new CommentLists(ws.state).on(owner)).toStrictEqual([]);
    expect(new CommentLists(ws.state).counts().size).toBe(0);
  });

  it("finds tasks by the text and file names of their comments", () => {
    const { ws, owner } = Discussed.seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Pay rent"),
        Workspaces.noDefaults,
      ),
    );
    ws.run(
      new CommentActions(ws.context()).add(owner, "Ask about the LATCH", [
        Discussed.receipt,
      ]),
    );
    const search = (text: string): string[] =>
      new ViewResolver(ws.state)
        .resolve({ kind: "query", query: `search: ${text}` }, ws.now)
        .groups.flatMap((group) => group.nodes.map((node) => node.task.title));
    expect(search("latch")).toStrictEqual(["Fix gate"]);
    expect(search("receipt")).toStrictEqual(["Fix gate"]);
    expect(search("rent")).toStrictEqual(["Pay rent"]);
  });

  it("describes files: pictures, links, and sizes", () => {
    vi.stubGlobal("window", { location: { pathname: "/" } });
    expect(Attachments.isPicture(Discussed.picture)).toBe(true);
    expect(Attachments.isPicture(Discussed.receipt)).toBe(false);
    expect(Attachments.fileUrl(Discussed.receipt)).toBe("/api/files/f%2F2");
    expect(Attachments.sizeText(512)).toBe("512 B");
    expect(Attachments.sizeText(2048)).toBe("2.0 KB");
    expect(Attachments.sizeText(3_500_000)).toBe("3.3 MB");
    expect(Attachments.sizeText(50 * 1024 * 1024)).toBe("50 MB");
    expect(Attachments.sizeText(5 * 1024 ** 4)).toBe("5120 GB");
  });
});

describe("reactions", () => {
  it("are added and taken back by the same press", () => {
    const ws = Workspaces.team();
    const owner: CommentOwner = { kind: "task", id: ws.task("Pack").id };
    ws.run(new CommentActions(ws.context()).add(owner, "Bring the tent", []));
    const press = (): unknown => {
      const [comment] = new CommentLists(ws.state).on(owner);
      assert.ok(comment !== undefined, "No comment");
      ws.run(new ReactionActions(ws.context()).toggle(comment, "🎉"));
      return new CommentLists(ws.state).on(owner)[0]?.reactions;
    };
    expect(press()).toStrictEqual([{ emoji: "🎉", userIds: ["ana"] }]);
    expect(press()).toStrictEqual([]);
  });
});
