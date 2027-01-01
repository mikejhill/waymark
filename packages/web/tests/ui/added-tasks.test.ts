/** @file Tests for adding a typed task with its files, and for opening it. */

import type { Attachment } from "@waymark/core";
import type { Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { AddedTasks } from "../../src/ui/added-tasks.ts";
import { TaskLineActions } from "../../src/workspace/index.ts";
import { Workspaces } from "../workspace-fixtures.ts";
import { Screen } from "./screen.ts";

/** What goes along with a typed task. */
class Typed {
  /** A file that was sent to the server already. */
  static readonly photo: Attachment = {
    id: "file",
    name: "photo.png",
    type: "image/png",
    size: 3,
  };

  /** The commands that add a task. */
  static commands(screen: Screen, line: string): readonly Command[] {
    const { ws } = screen;
    return new TaskLineActions(ws.context()).add(
      ws.draft(line),
      Workspaces.noDefaults,
    );
  }
}

describe("AddedTasks", () => {
  it("adds a task alone", () => {
    const screen = Screen.inbox([]);
    const commands = Typed.commands(screen, "One");
    const extra = { files: [], open: false };
    expect(AddedTasks.run(screen.controller, commands, extra)).toBe(true);
    expect(screen.titles).toStrictEqual(["One"]);
    expect(screen.ws.state.comment.size).toBe(0);
    expect(screen.openId).toBeNull();
  });

  it("adds its files in one comment, and opens it when asked to", () => {
    const screen = Screen.inbox([]);
    const commands = Typed.commands(screen, "One");
    const extra = { files: [Typed.photo], open: true };
    AddedTasks.run(screen.controller, commands, extra);
    const { id } = screen.ws.task("One");
    expect([...screen.ws.state.comment.values()]).toMatchObject([
      { taskId: id, attachments: [Typed.photo] },
    ]);
    expect(screen.openId).toBe(id);
  });

  it("adds nothing more where no task is among the commands", () => {
    const screen = Screen.inbox([]);
    const extra = { files: [Typed.photo], open: true };
    AddedTasks.run(screen.controller, [], extra);
    expect(screen.ws.state.comment.size).toBe(0);
    expect(screen.openId).toBeNull();
  });
});
