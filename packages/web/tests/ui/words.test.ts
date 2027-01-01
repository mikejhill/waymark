/** @file Tests for what the screens say, and which icon stands for what. */

import { describe, expect, it } from "vitest";

import type { SyncStatus } from "../../src/sync/index.ts";
import { ConnectionText } from "../../src/ui/connection-text.ts";
import { DataText } from "../../src/ui/data-text.ts";
import { GroupLists } from "../../src/ui/group-lists.ts";
import { PlaceIcons } from "../../src/ui/place-icons.ts";
import { TokenLabels } from "../../src/ui/token-labels.ts";
import type { TaskGroup } from "../../src/workspace/index.ts";
import { Screen } from "./screen.ts";

const SYNCED: SyncStatus = {
  state: "synced",
  queued: 0,
  message: null,
  kept: "yes",
  lost: [],
};

const NOTHING_ADDED = {
  tasks: 0,
  projects: 0,
  comments: 0,
  files: 0,
  skipped: 0,
  unread: [],
};

describe("ConnectionText", () => {
  it.each([
    [{ state: "queued", queued: 3 }, "Saving 3…"],
    [{ state: "syncing" }, "Syncing…"],
    [{ state: "synced" }, "Synced"],
  ] as const)("quietly says %o as %s", (status, text) => {
    const whole = { ...SYNCED, ...status };
    expect(ConnectionText.quiet(whole)).toBe(text);
    expect(ConnectionText.troubleOf(whole)).toBeNull();
  });

  it.each([
    [
      { state: "offline" },
      "Offline",
      "You can go on working. Changes are kept on this device.",
    ],
    [
      { state: "offline", queued: 1 },
      "Offline",
      "1 change is kept on this device and sent when you are back.",
    ],
    [
      { state: "offline", queued: 2 },
      "Offline",
      "2 changes are kept on this device and sent when you are back.",
    ],
    [
      { state: "offline", kept: "saving" },
      "Offline",
      "Your last change is being saved on this device.",
    ],
    [
      { state: "offline", kept: "no" },
      "Offline",
      "This browser did not save your changes. Keep this page open until you are back.",
    ],
    [{ state: "signedOut" }, "Signed Out", "Sign in again to sync."],
    [{ state: "signedOut", message: "Bye" }, "Signed Out", "Bye"],
    [{ state: "error" }, "Sync Error", "The server refused what was sent."],
    [{ state: "error", message: "No" }, "Sync Error", "No"],
    [
      { state: "error", message: "No", kept: "no", queued: 1 },
      "Sync Error",
      "This browser did not save your changes. Keep this page open until you are back. No",
    ],
  ] as const)("says %o as %s: %s", (status, title, text) => {
    expect(ConnectionText.troubleOf({ ...SYNCED, ...status })).toStrictEqual([
      title,
      text,
    ]);
  });
});

describe("DataText", () => {
  it.each([
    [{ tasks: 1, projects: 2 }, "Added 1 task and 2 projects"],
    [
      { tasks: 3, projects: 1, comments: 1, files: 2 },
      "Added 3 tasks, 1 project, 1 comment, and 2 files",
    ],
  ])("says what %o added", (added, text) => {
    expect(DataText.summary({ ...NOTHING_ADDED, ...added })).toBe(text);
  });

  it("says what was left out, and why", () => {
    const unread = [{ name: "a.png", reason: "too large" }];
    expect(DataText.leftOut(NOTHING_ADDED)).toStrictEqual([]);
    expect(
      DataText.leftOut({ ...NOTHING_ADDED, unread, skipped: 1 }),
    ).toStrictEqual([
      "a.png: too large",
      "1 line or item that held no task, or belonged to nothing in the file",
    ]);
  });

  it.each([
    [0, "1 KB"],
    [2048, "2 KB"],
    [1_572_864, "1.5 MB"],
  ])("says %i bytes as %s", (bytes, text) => {
    expect(DataText.size(bytes)).toBe(text);
  });
});

describe("GroupLists", () => {
  const today = { kind: "builtin", id: "today" } as const;
  const group: TaskGroup = {
    key: "g",
    title: "G",
    sectionId: null,
    nodes: [],
  };

  it("says what to do about an empty view, where something can be done", () => {
    expect(GroupLists.emptyMessage(today, true)).toBe(
      "Nothing planned for today. Add a task below.",
    );
    expect(GroupLists.emptyMessage({ kind: "query", query: "p1" }, false)).toBe(
      "No tasks match.",
    );
  });

  it("knows a view of one project, and one whose tasks can be dragged", () => {
    expect(GroupLists.isOneProject({ kind: "project", id: "p" })).toBe(true);
    expect(GroupLists.isOneProject({ kind: "builtin", id: "inbox" })).toBe(
      true,
    );
    expect(GroupLists.isOneProject(today)).toBe(false);
    expect(GroupLists.isDraggable(today)).toBe(true);
    expect(GroupLists.isDraggable({ kind: "trash" })).toBe(false);
  });

  it("shows no sub-tasks on a board, and nothing while folded", () => {
    const screen = Screen.inbox(["One", "Two"]);
    const nodes = screen.visible.map((task, depth) => ({ task, depth }));
    const shown = { ...group, nodes };
    expect(GroupLists.nodesShown("list", shown)).toHaveLength(2);
    expect(GroupLists.nodesShown("board", shown)).toHaveLength(1);
    const place = { kind: "named", id: "g" } as const;
    const fold = { place, folded: true };
    expect(GroupLists.nodesShown("list", { ...shown, fold })).toStrictEqual([]);
  });

  it("names a group's classes", () => {
    expect(GroupLists.classOf(false, group, false, false)).toBe("group");
    const inner = { ...group, within: "p", projectId: "p" };
    expect(GroupLists.classOf(true, inner, true, true)).toBe(
      "group column within project folded drop-end",
    );
  });

  it("puts new tasks before the first section, or the completed ones", () => {
    const section = { ...group, sectionId: "s" };
    expect(GroupLists.endOfLoose([group, section])).toBe(1);
    expect(GroupLists.endOfLoose([group, { ...group, key: "completed" }])).toBe(
      1,
    );
    expect(GroupLists.endOfLoose([{ ...section, within: "p" }])).toBe(1);
  });

  it("finds the marked tasks once each, in the order of the view", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]);
    const { view } = screen.mark("Three", "One");
    const twice = { ...view, groups: [...view.groups, ...view.groups] };
    expect(
      GroupLists.selectedIn(twice, screen.marks).map(({ title }) => title),
    ).toStrictEqual(["One", "Three"]);
  });
});

describe("PlaceIcons", () => {
  it.each([
    [{ kind: "builtin", id: "today" }, "sun"],
    [{ kind: "settings", section: "security" }, "shield"],
    [{ kind: "project", id: "p" }, "folder"],
  ] as const)("shows %o as %s", (ref, icon) => {
    expect(PlaceIcons.of(ref)).toBe(icon);
  });
});

describe("TokenLabels", () => {
  it("names what was recognized", () => {
    const token = { kind: "due", start: 0, end: 9, text: "tomorrow " } as const;
    expect(TokenLabels.of(token)).toBe("Date: tomorrow");
    expect(TokenLabels.of({ ...token, kind: "uncompletable" })).toBe("Note");
  });
});
