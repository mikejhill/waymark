/** @file Tests for comments: order, counts, edits, removal, and search over their text. */

import { describe, expect, it } from "vitest";

import {
  CommentActions,
  ProjectActions,
  TaskLineActions,
  commentCounts,
  commentsOn,
  fileUrl,
  isPicture,
  resolveView,
  sizeText,
  toggleReaction,
  EntityActions,
  type CommentOwner,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, team, Workspace } from "./workspace-fixtures.ts";

const PICTURE = { id: "f1", name: "gate.png", type: "image/png", size: 2048 };
const RECEIPT = {
  id: "f/2",
  name: "receipt.pdf",
  type: "application/pdf",
  size: 3_500_000,
};

/** A workspace with a Fix gate task, and its owner. */
function seeded(): { ws: Workspace; owner: CommentOwner } {
  const ws = new Workspace();
  ws.run(
    new TaskLineActions(ws.context()).add(ws.draft("Fix gate"), NO_DEFAULTS),
  );
  return { ws, owner: { kind: "task", id: ws.task("Fix gate").id } };
}

describe("comments", () => {
  it("adds comments oldest first and skips empty ones", () => {
    const { ws, owner } = seeded();
    ws.run(
      new CommentActions(ws.context()).add(owner, "  Hinge is bent  ", []),
    );
    const later = { ...ws.context(), now: new Date(ws.now.getTime() + 60_000) };
    ws.run(new CommentActions(later).add(owner, "", [PICTURE]));
    expect(
      new CommentActions(ws.context()).add(owner, "   ", []),
    ).toStrictEqual([]);
    expect(
      commentsOn(ws.state, owner).map((c) => [c.body, c.attachments.length]),
    ).toStrictEqual([
      ["Hinge is bent", 0],
      ["", 1],
    ]);
    expect(commentCounts(ws.state).get(owner.id)).toBe(2);
  });

  it("orders comments made at the same moment by id", () => {
    const { ws, owner } = seeded();
    ws.run([
      ...new CommentActions(ws.context()).add(owner, "first", []),
      ...new CommentActions(ws.context()).add(owner, "second", []),
    ]);
    const ids = commentsOn(ws.state, owner).map((c) => c.id);
    expect(ids).toStrictEqual([...ids].sort());
  });

  it("edits text but never leaves a comment empty, and removes one for good", () => {
    const { ws, owner } = seeded();
    ws.run(new CommentActions(ws.context()).add(owner, "Hinge", []));
    const comment = commentsOn(ws.state, owner)[0];
    if (comment === undefined) {
      throw new Error("No comment");
    }
    expect(
      new CommentActions(ws.context()).edit(comment, "Hinge"),
    ).toStrictEqual([]);
    expect(new CommentActions(ws.context()).edit(comment, " ")).toStrictEqual(
      [],
    );
    ws.run(new CommentActions(ws.context()).edit(comment, "Hinge and latch"));
    expect(commentsOn(ws.state, owner)[0]?.body).toBe("Hinge and latch");
    ws.run(new CommentActions(ws.context()).remove(comment));
    expect(commentsOn(ws.state, owner)).toStrictEqual([]);
  });

  it("keeps project comments apart and hides comments of trashed tasks", () => {
    const { ws, owner } = seeded();
    ws.run(new ProjectActions(ws.context()).add("Yard", null));
    const project: CommentOwner = { kind: "project", id: ws.projectId("Yard") };
    ws.run(new CommentActions(ws.context()).add(project, "Spring list", []));
    ws.run(new CommentActions(ws.context()).add(owner, "Hinge", []));
    expect(commentsOn(ws.state, project).map((c) => c.body)).toStrictEqual([
      "Spring list",
    ]);
    ws.run(new EntityActions(ws.context()).trash("task", owner.id));
    expect(commentsOn(ws.state, owner)).toStrictEqual([]);
    expect(commentCounts(ws.state).size).toBe(0);
  });

  it("finds tasks by the text and file names of their comments", () => {
    const { ws, owner } = seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Pay rent"), NO_DEFAULTS),
    );
    ws.run(
      new CommentActions(ws.context()).add(owner, "Ask about the LATCH", [
        RECEIPT,
      ]),
    );
    const search = (text: string): string[] =>
      resolveView(
        ws.state,
        { kind: "query", query: `search: ${text}` },
        ws.now,
      ).groups.flatMap((group) => group.nodes.map((node) => node.task.title));
    expect(search("latch")).toStrictEqual(["Fix gate"]);
    expect(search("receipt")).toStrictEqual(["Fix gate"]);
    expect(search("rent")).toStrictEqual(["Pay rent"]);
  });

  it("describes files: pictures, links, and sizes", () => {
    expect(isPicture(PICTURE)).toBe(true);
    expect(isPicture(RECEIPT)).toBe(false);
    expect(fileUrl(RECEIPT)).toBe("/api/files/f%2F2");
    expect(sizeText(512)).toBe("512 B");
    expect(sizeText(2048)).toBe("2.0 KB");
    expect(sizeText(3_500_000)).toBe("3.3 MB");
    expect(sizeText(50 * 1024 * 1024)).toBe("50 MB");
    expect(sizeText(5 * 1024 ** 4)).toBe("5120 GB");
  });
});

describe("reactions", () => {
  it("are added and taken back by the same press", () => {
    const ws = team();
    const owner: CommentOwner = { kind: "task", id: ws.task("Pack").id };
    ws.run(new CommentActions(ws.context()).add(owner, "Bring the tent", []));
    const press = (): unknown => {
      const [comment] = commentsOn(ws.state, owner);
      if (comment === undefined) {
        throw new Error("No comment");
      }
      ws.run(toggleReaction(ws.context(), comment, "🎉"));
      return commentsOn(ws.state, owner)[0]?.reactions;
    };
    expect(press()).toStrictEqual([{ emoji: "🎉", userIds: ["ana"] }]);
    expect(press()).toStrictEqual([]);
  });
});
