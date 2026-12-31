/** @file Tests for what is kept of unfinished lines and texts, and what saving them would do. */

import { beforeEach, describe, expect, it } from "vitest";

import { Departures } from "../../src/ui/departures.ts";
import { Drafts } from "../../src/ui/drafts.ts";
import { LineStarts } from "../../src/ui/line-starts.ts";
import { ListTexts } from "../../src/ui/list-texts.ts";
import { NewTaskKeys } from "../../src/ui/new-task-keys.ts";
import { TextStarts } from "../../src/ui/text-starts.ts";
import {
  EntityActions,
  ProjectActions,
  TaskActions,
  ViewResolver,
} from "../../src/workspace/index.ts";
import { Workspace } from "../workspace-fixtures.ts";
import { Screen } from "./screen.ts";

const INBOX_VIEW = { kind: "builtin", id: "inbox" } as const;
const LEFT = { text: "Left behind", disabled: [] };

describe("Drafts", () => {
  it("keeps what was left in a line until it is empty", () => {
    const drafts = new Drafts();
    const line = { text: "Sweep", disabled: [] };
    expect(drafts.of("inbox")).toBe(Drafts.nothing);
    drafts.keep("inbox", line);
    expect(drafts.of("inbox")).toBe(line);
    drafts.keep("inbox", { text: "", disabled: [] });
    expect(drafts.of("inbox")).toBe(Drafts.nothing);
  });

  it.each([
    [{}, true],
    [{ subTasks: [" "] }, true],
    [{ description: "x" }, false],
    [{ picks: { labels: [] } }, false],
    [{ subTasks: ["x"] }, false],
    // Emptying a task's own line is an edit.
    [{ opened: { text: "x", description: "" } }, false],
  ])("a line with %o is empty: %s", (rest, isEmpty) => {
    expect(Drafts.isEmpty({ text: "", disabled: [], ...rest })).toBe(isEmpty);
  });

  it("keeps the text of a view, and forgets it", () => {
    const drafts = new Drafts();
    const text = TextStarts.ofList(new Workspace().context(), INBOX_VIEW);
    drafts.keepText("inbox", text);
    expect(drafts.textOf("inbox")).toBe(text);
    drafts.keepText("inbox", null);
    expect(drafts.textOf("inbox")).toBeNull();
    expect(Drafts.taskKey("t")).toBe("task-line/t");
  });
});

describe("Drafts of what was shared", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("go on in quick add", () => {
    const asked = { title: "Read this", description: "https://x.test/" };
    const drafts = Drafts.startedWith("me", asked);
    expect(drafts.of(NewTaskKeys.quickAdd)).toMatchObject({
      text: "Read this",
      description: "https://x.test/",
    });
  });

  it("leave what was unfinished to be gone on with", () => {
    new Drafts("me").keep(NewTaskKeys.quickAdd, LEFT);
    const drafts = Drafts.startedWith("me", { title: "New", description: "" });
    expect(drafts.of(NewTaskKeys.quickAdd).text).toBe("New");
    drafts.show(NewTaskKeys.quickAdd);
    expect(drafts.leftBehind()?.line).toStrictEqual(LEFT);
  });

  it("change nothing when nothing was shared", () => {
    new Drafts("me").keep(NewTaskKeys.quickAdd, LEFT);
    for (const asked of [null, { title: "", description: "" }]) {
      const drafts = Drafts.startedWith("me", asked);
      expect(drafts.of(NewTaskKeys.quickAdd)).toStrictEqual(LEFT);
    }
  });
});

describe("LineStarts", () => {
  const begin = { line: { text: "today ", disabled: [] }, picks: {} };

  it("starts with what it is given, or what the view gives", () => {
    expect(LineStarts.of({}, undefined).text).toBe("");
    expect(
      LineStarts.of({ initial: "Sweep", described: "all" }, undefined),
    ).toMatchObject({ text: "Sweep", description: "all" });
    expect(LineStarts.of({}, begin).text).toBe("today ");
  });

  it("goes on with what was left, unless that is nothing", () => {
    const left = { text: "Patch", disabled: [2] };
    expect(LineStarts.of({ unfinished: left }, begin)).toMatchObject({
      text: "Patch",
      disabled: [2],
      written: [],
    });
    const empty = { text: "", disabled: [] };
    expect(LineStarts.of({ unfinished: empty }, begin).text).toBe("today ");
    expect(LineStarts.of({ unfinished: empty }, undefined).text).toBe("");
  });
});

describe("ListTexts", () => {
  let ws: Workspace;

  beforeEach(() => {
    ({ ws } = Screen.inbox(["One"]));
    ws.run(new ProjectActions(ws.context()).add("Boat", null));
  });

  it("begins with the tasks of the list, or with nothing to add to it", () => {
    const text = TextStarts.ofList(ws.context(), INBOX_VIEW);
    expect(ListTexts.entriesOf(text)).toMatchObject([{ text: "One" }]);
    expect(ListTexts.entriesOf({ ...text, kind: "add" })).toStrictEqual([]);
  });

  it("adds pasted lines to the view, or to the project or section they were pasted in", () => {
    const inbox = ws.projectId("Inbox");
    ws.run(new ProjectActions(ws.context()).addSection(inbox, "Jibs"));
    const [sectionId = ""] = [...ws.state.section.keys()];
    const { state, now } = ws;
    const at = {
      state,
      now,
      viewRef: INBOX_VIEW,
      view: new ViewResolver(state).resolve(INBOX_VIEW, now),
    };
    expect(TextStarts.toAdd(at, "Patch", null).target).toMatchObject({
      projectId: inbox,
      sectionId: null,
    });
    expect(
      TextStarts.toAdd(at, "Patch", { projectId: inbox, sectionId }).target,
    ).toMatchObject({
      projectId: inbox,
      sectionId,
    });
  });

  it("finds a project that a new line named, and that was archived since", () => {
    const text = TextStarts.ofList(ws.context(), INBOX_VIEW);
    const entries = ListTexts.entriesOf(text);
    const written = "One\nPatch #Boat";
    expect(
      ListTexts.lostProject(ws.context(), text, entries, written),
    ).toBeNull();
    ws.run(
      new EntityActions(ws.context()).trash("project", ws.projectId("Boat")),
    );
    expect(ListTexts.lostProject(ws.context(), text, entries, written)).toBe(
      "Boat",
    );
    expect(
      ListTexts.lostProject(ws.context(), text, entries, "One\nPatch"),
    ).toBeNull();
  });

  it("finds a project that takes no tasks any more", () => {
    const task = ws.task("One");
    const boat = ws.projectId("Boat");
    const moved = (projectId: string) =>
      [
        {
          id: "c",
          type: "update",
          at: ws.now.toISOString(),
          target: { kind: "task", id: task.id, changes: { projectId } },
        },
      ] as const;
    expect(ListTexts.closedTo(ws.state, moved(boat))).toBeNull();
    expect(ListTexts.closedTo(ws.state, moved("gone"))).toBe(
      "a project that is gone",
    );
    expect(
      ListTexts.closedTo(
        ws.state,
        new TaskActions(ws.context()).toggleComplete(task),
      ),
    ).toBeNull();
  });

  it("says what was done", () => {
    expect(ListTexts.labelOf(true, "Inbox", 0)).toBe("Edited Inbox as text");
    expect(ListTexts.labelOf(false, "Inbox", 2)).toBe("Added 2 tasks");
  });
});

describe("Departures", () => {
  it("keeps completed tasks as they were for a moment, with their sub-tasks", () => {
    const screen = Screen.inbox(["One", "Two"]);
    const { ws } = screen;
    const before = ws.state;
    const commands = ws.run(
      new TaskActions(ws.context()).toggleComplete(ws.task("One")),
    );
    const gone = Departures.completedBy(commands, before, ws.state);
    expect(gone.map(({ title }) => title)).toStrictEqual(["One"]);
    const leaving = new Map(gone.map((task) => [task.id, task]));
    const shown = Departures.withLeaving(ws.state, leaving);
    expect(shown.task.get(gone[0]?.id ?? "")?.completedAt).toBeNull();
    expect(Departures.withLeaving(ws.state, Departures.none)).toBe(ws.state);
    expect(Departures.completedBy([], before, ws.state)).toStrictEqual([]);
  });
});
