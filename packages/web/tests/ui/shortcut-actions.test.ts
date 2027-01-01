/** @file Tests for what each shortcut does to the list, its sections, its tasks, and the page. */

import assert from "node:assert/strict";

import { describe, expect, it, vi } from "vitest";

import { Headings } from "../../src/ui/headings.ts";
import { KeyTargets } from "../../src/ui/key-targets.ts";
import { RowTyping } from "../../src/ui/row-work.ts";
import {
  ShortcutActions,
  type ShellActions,
} from "../../src/ui/shortcut-actions.ts";
import {
  FoldActions,
  ProjectActions,
  type ShortcutAction,
} from "../../src/workspace/index.ts";
import { Screen } from "./screen.ts";

/** Presses shortcuts on a screen. */
class Keys {
  readonly shell: ShellActions = {
    undo: vi.fn(),
    redo: vi.fn(),
    addTask: vi.fn(),
    speak: vi.fn(),
    search: vi.fn(),
    listKeys: vi.fn(),
  };
  readonly #screen: Screen;

  constructor(screen: Screen) {
    this.#screen = screen;
  }

  /** Press shortcuts one after another, each on the screen as it then is. */
  press(...actions: readonly ShortcutAction[]): Screen {
    for (const action of actions) {
      new ShortcutActions(this.#screen.scope(), this.shell).all()[action]();
    }
    return this.#screen;
  }

  /** Press shortcuts on a screen. */
  static on(screen: Screen, ...actions: readonly ShortcutAction[]): Screen {
    return new Keys(screen).press(...actions);
  }
}

/** Stands in for the bar for selected tasks. */
class Bars {
  /** A bar whose Edit menu is open, where pressing a field puts the focus into it. */
  static withEdit(field: string): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "bulk-bar";
    bar.innerHTML = `<div data-menu="edit"><button aria-expanded="true"></button><button data-item="${field}"></button><input data-name="bar ${field}"></div>`;
    bar
      .querySelector(`[data-item="${field}"]`)
      ?.addEventListener("click", () => {
        bar.querySelector("input")?.focus();
      });
    return bar;
  }
}

describe("shortcuts that go through the list", () => {
  it("begin at the top going down, and at the line for new tasks going up", () => {
    expect(Keys.on(Screen.inbox(["One", "Two"]), "next").selected).toBe("One");
    const screen = Keys.on(Screen.inbox(["One", "Two"]), "previous");
    expect([screen.focused, screen.selected]).toStrictEqual(["add", null]);
    expect(Keys.on(screen, "previous").selected).toBe("Two");
  });

  it("stop at the ends", () => {
    const screen = Screen.inbox(["One", "Two"]);
    Keys.on(screen, "next", "next", "next", "next");
    expect(screen.focused).toBe("add");
    Keys.on(screen, "previous", "previous", "previous");
    expect(screen.selected).toBe("One");
  });

  it("stop at a section's heading, which then has the focus", () => {
    const screen = Screen.inbox(["One", "Two /Jibs"], ["Jibs"]);
    // The first heading is that of the tasks in no section, which end in a line for more.
    Keys.on(screen, "next", "next", "next", "next");
    expect([screen.focused, screen.selected]).toStrictEqual(["Jibs", null]);
    Keys.on(screen, "next");
    expect([screen.focused, screen.selected]).toStrictEqual(["body", "Two"]);
    Keys.on(screen, "next");
    expect([screen.focused, screen.selected]).toStrictEqual(["add", null]);
  });

  it("type in the line they are at, and leave it an Escape at a time", () => {
    const screen = Screen.inbox(["One"]);
    Keys.on(screen, "previous", "edit");
    expect(screen.focused).toBe("new task");
    Keys.on(screen, "close");
    expect(screen.focused).toBe("add");
    Keys.on(screen, "close");
    expect(screen.focused).toBe("body");
  });

  it("press the button that opens a line", () => {
    const screen = Keys.on(Screen.inbox(["One"]), "previous");
    const press = vi.fn();
    const stop = document.querySelector("[data-add-stop]");
    assert.ok(stop !== null);
    stop.innerHTML = '<button class="add-button"></button>';
    stop.firstElementChild?.addEventListener("click", press);
    Keys.on(screen, "edit");
    expect(press).toHaveBeenCalledOnce();
  });

  it("go on from the task that was pressed", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]).select("One");
    expect(Keys.on(screen.press("Two"), "next").selected).toBe("Three");
  });

  it("go ten tasks at a time with the page keys, and no further than the ends", () => {
    const screen = Screen.inbox(
      Array.from({ length: 15 }, (_, index) => `Task ${String(index + 1)}`),
    );
    expect(Keys.on(screen, "pageDown").selected).toBe("Task 10");
    expect(Keys.on(screen, "pageDown").selected).toBe("Task 15");
    expect(Keys.on(screen, "pageUp").selected).toBe("Task 5");
    expect(Keys.on(screen, "pageUp").selected).toBe("Task 1");
  });

  it("go to the rows of a page of places first", () => {
    const screen = Screen.inbox(["One"]);
    document.body.innerHTML = `
      <div class="manage-row"><a href="#a" data-name="a"></a></div>
      <div class="manage-row"><a href="#b" data-name="b"></a></div>`;
    Keys.on(screen, "next");
    expect(screen.focused).toBe("a");
    Keys.on(screen, "previous");
    expect(screen.focused).toBe("b");
    expect(screen.selected).toBeNull();
  });
});

describe("shortcuts on a section", () => {
  it("fold it and unfold it", () => {
    const screen = Screen.inbox(["Two /Jibs"], ["Jibs"]).focusHeading("Jibs");
    Keys.on(screen, "fold");
    expect(screen.titles).toStrictEqual([]);
    Keys.on(screen.focusHeading("Jibs"), "unfold");
    expect(screen.titles).toStrictEqual(["Two"]);
  });

  it("begin to rename it", () => {
    const screen = Screen.inbox([], ["Jibs"]).focusHeading("Jibs");
    const press = vi.fn();
    document.querySelector(".heading-name")?.addEventListener("click", press);
    Keys.on(screen, "edit");
    expect(press).toHaveBeenCalledOnce();
  });

  it("rename it in its menu where the name is only text", () => {
    const screen = Screen.inbox([], ["Jibs"]).focusHeading("Jibs");
    document.querySelector(".heading-name")?.remove();
    const rename = vi.fn();
    document.body.addEventListener(
      "contextmenu",
      () => {
        const menu = document.createElement("div");
        menu.className = "context-menu";
        menu.innerHTML = '<button class="menu-item"></button>';
        menu.firstElementChild?.addEventListener("click", rename);
        document.body.append(menu);
      },
      { once: true },
    );
    Keys.on(screen, "edit");
    expect(rename).toHaveBeenCalledOnce();
  });

  it("move it, and it keeps the focus", () => {
    const screen = Screen.inbox([], ["Jibs", "Spare"]).focusHeading("Jibs");
    Keys.on(screen, "moveDown");
    expect(screen.view.groups.map(({ title }) => title)).toStrictEqual([
      null,
      "Spare",
      "Jibs",
    ]);
    expect(screen.focused).toBe("Jibs");
    expect(screen.said).toStrictEqual(["Moved Jibs"]);
  });

  it("ask in its menu whether to delete it", () => {
    const screen = Screen.inbox([], ["Jibs", "Spare"]).focusHeading("Jibs");
    const ask = vi.fn();
    document.body.addEventListener(
      "contextmenu",
      () => {
        const menu = document.createElement("div");
        menu.className = "menu-card";
        menu.innerHTML = '<button data-item="delete"></button>';
        menu.firstElementChild?.addEventListener("click", ask);
        document.body.append(menu);
      },
      { once: true },
    );
    Keys.on(screen, "delete");
    expect(ask).toHaveBeenCalledOnce();
    expect(screen.said).toStrictEqual([]);
  });

  it.each([
    ["Jibs", "Spare"],
    ["Spare", "Jibs"],
  ])("go on beside %s once it is deleted", (gone, beside) => {
    const screen = Screen.inbox([], ["Jibs", "Spare"]).focusHeading(gone);
    const land = vi.spyOn(HTMLElement.prototype, "focus");
    Headings.landBeside(Headings.focused() ?? "");
    expect(screen.said).toStrictEqual([]);
    expect(land.mock.contexts).toMatchObject([{ dataset: { name: beside } }]);
  });

  it("do nothing to a task beside it", () => {
    const screen = Screen.inbox(["One", "Two /Jibs"], ["Jibs"]);
    screen.controller.openTask(screen.ws.task("One").id);
    Keys.on(screen.focusHeading("Jibs"), "priority1");
    expect(screen.ws.task("One").priority).toBe(4);
  });
});

describe("shortcuts on a task", () => {
  it("open it", () => {
    const screen = Keys.on(Screen.inbox(["One"]).select("One"), "open");
    expect(screen.openId).toBe(screen.ws.task("One").id);
  });

  it("go into its details once it is open", () => {
    const screen = Keys.on(Screen.inbox(["One"]).select("One"), "open", "open");
    // The first stop of the details is a field's button.
    expect(screen.openId).not.toBeNull();
  });

  it("open the one Tab went to", () => {
    const screen = Screen.inbox(["One", "Two"]).select("One");
    screen.row("Two").querySelector("button")?.focus();
    Keys.on(screen, "open");
    expect(screen.openId).toBe(screen.ws.task("Two").id);
  });

  it("do nothing when none is meant", () => {
    const screen = Screen.inbox(["One"]);
    Keys.on(
      screen,
      "open",
      "edit",
      "addSubTask",
      "asText",
      "due",
      "mark",
      "moveUp",
      "indent",
      "outdent",
      "complete",
      "priority1",
    );
    expect([screen.openId, screen.said]).toStrictEqual([null, []]);
  });

  it("complete it, and go on from the one after it, or before it at the end", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]).select("Two");
    Keys.on(screen, "complete");
    expect([screen.titles, screen.selected]).toStrictEqual([
      ["One", "Three"],
      "Three",
    ]);
    Keys.on(screen, "complete");
    expect(screen.selected).toBe("One");
    Keys.on(screen, "complete");
    expect([screen.titles, screen.selected]).toStrictEqual([[], null]);
  });

  it("complete all that are marked, and unmark them", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]).mark("One", "Three");
    Keys.on(screen, "complete");
    expect([screen.titles, screen.marks.size]).toStrictEqual([["Two"], 0]);
  });

  it("delete marked tasks rather than the section with the focus", () => {
    const screen = Screen.inbox(["One"], ["Jibs"]).mark("One");
    Keys.on(screen.focusHeading("Jibs"), "delete");
    expect(screen.titles).toStrictEqual([]);
    expect(screen.view.groups.map(({ title }) => title)).toContain("Jibs");
  });

  it.each([
    ["priority1", 1],
    ["priority2", 2],
    ["priority3", 3],
  ] as const)("give it %s", (action, priority) => {
    const screen = Screen.inbox(["One"]).select("One");
    Keys.on(screen, action);
    expect(screen.ws.task("One").priority).toBe(priority);
    Keys.on(screen, "priority4");
    expect(screen.ws.task("One").priority).toBe(4);
  });

  it("put it in the focus of today, and take it out", () => {
    const screen = Screen.inbox(["One"]).select("One");
    Keys.on(screen, "focus", "focus");
    expect(screen.said).toStrictEqual([
      "Added 1 task to today’s focus",
      "Removed 1 task from today’s focus",
    ]);
  });

  it("change the open one when no other is meant", () => {
    const screen = Screen.inbox(["One"]);
    screen.controller.openTask(screen.ws.task("One").id);
    Keys.on(screen, "priority2");
    expect(screen.ws.task("One").priority).toBe(2);
  });

  it("move it, and make it a sub-task and back", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    Keys.on(screen, "moveUp");
    expect(screen.titles).toStrictEqual(["Two", "One"]);
    Keys.on(screen, "moveDown", "indent");
    expect(screen.ws.task("Two").parentId).toBe(screen.ws.task("One").id);
    Keys.on(screen, "outdent");
    expect(screen.ws.task("Two").parentId).toBeNull();
  });

  it("hide and show its sub-tasks", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    Keys.on(screen, "indent");
    Keys.on(screen.select("One"), "fold");
    expect(screen.titles).toStrictEqual(["One"]);
    Keys.on(screen, "unfold");
    expect(screen.titles).toStrictEqual(["One", "Two"]);
  });

  it("go to what a task is under, and into it", () => {
    const screen = Screen.inbox(["One /Jibs", "Two /Jibs"], ["Jibs"]);
    Keys.on(screen.select("Two"), "indent");
    Keys.on(screen, "fold");
    expect(screen.selected).toBe("One");
    Keys.on(screen, "unfold");
    expect(screen.selected).toBe("Two");
    expect(screen.titles).toStrictEqual(["One", "Two"]);
    // Out of a task that hides its own, and then to the heading.
    Keys.on(screen, "fold", "fold");
    expect(screen.titles).toStrictEqual(["One"]);
    Keys.on(screen, "fold");
    expect([screen.selected, screen.focused]).toStrictEqual([null, "Jibs"]);
    Keys.on(screen, "unfold");
    expect(screen.selected).toBe("One");
  });

  it("leave one without sub-tasks as it is", () => {
    const screen = Keys.on(Screen.inbox(["One"]).select("One"), "fold");
    expect(screen.said).toStrictEqual([]);
  });

  it("mark it and unmark it", () => {
    const screen = Screen.inbox(["One"]).select("One");
    expect(Keys.on(screen, "mark").marks.size).toBe(1);
    expect(Keys.on(screen, "mark").marks.size).toBe(0);
  });

  it("edit its title in its row, or in its details where it has none", () => {
    const screen = Screen.inbox(["One"]).select("One");
    const taskId = screen.ws.task("One").id;
    Keys.on(screen, "edit");
    expect(screen.work).toMatchObject({ kind: "title", taskId, group: "list" });
    expect(screen.openId).toBeNull();
    screen.controller.openTask(taskId);
    screen.row("One").remove();
    expect(Keys.on(screen, "edit").focused).toBe("title");
  });

  it("add a sub-task under its row, unfolded", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    Keys.on(screen, "indent");
    Keys.on(screen.select("One"), "fold", "addSubTask");
    const taskId = screen.ws.task("One").id;
    expect(screen.work).toStrictEqual({
      kind: "subTask",
      taskId,
      group: "list",
    });
    expect(screen.titles).toStrictEqual(["One", "Two"]);
  });

  it("add a sub-task to the marked task before another, and to none of several", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two").mark("One");
    Keys.on(screen, "addSubTask");
    expect(screen.work?.taskId).toBe(screen.ws.task("One").id);
    expect(screen.marks.size).toBe(0);
    screen.work = null;
    Keys.on(screen.mark("One", "Two"), "addSubTask");
    expect(screen.work).toBeNull();
    expect(screen.said.at(-1)).toMatch(/Select one task/);
  });

  it("add a task below it, whatever is marked", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two").mark("One");
    Keys.on(screen, "addBelow");
    expect(screen.work).toStrictEqual({
      kind: "below",
      taskId: screen.ws.task("Two").id,
      group: "list",
    });
    expect(screen.marks.size).toBe(1);
  });

  it("add no task below one that is completed", () => {
    const { ws } = Keys.on(Screen.inbox(["One"]).select("One"), "complete");
    const screen = new Screen(ws, { kind: "completed" }).select("One");
    Keys.on(screen, "addBelow");
    expect(screen.work).toBeNull();
    expect(screen.said.at(-1)).toMatch(/cannot be added below/);
  });

  it("are for the row that was pressed, where a task has several", () => {
    const screen = Screen.inbox(["One"]).press("One");
    const first = screen.row("One").cloneNode(true);
    assert.ok(first instanceof HTMLElement);
    first.dataset["in"] = "another";
    screen.row("One").before(first);
    Keys.on(screen, "edit");
    expect(screen.work?.group).toBe("list");
  });

  it("are for the sub-task the keys are at in the details, and not for the open task", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    Keys.on(screen, "indent");
    screen.select("One");
    screen.controller.openTask(screen.ws.task("One").id);
    const part = document.createElement("button");
    part.dataset["taskId"] = screen.ws.task("Two").id;
    document.querySelector(".panel")?.append(part);
    part.focus();
    Keys.on(screen, "complete");
    expect(screen.ws.task("Two").completedAt).not.toBeNull();
    expect(screen.ws.task("One").completedAt).toBeNull();
  });

  it("add a sub-task in its details from inside them", () => {
    const screen = Screen.inbox(["One"]);
    screen.controller.openTask(screen.ws.task("One").id);
    const press = vi.fn();
    const button = document.createElement("button");
    button.className = "add-button";
    button.addEventListener("click", press);
    vi.spyOn(screen.controller, "openTask").mockReturnValue(undefined);
    document.querySelector(".panel")?.append(button);
    button.focus();
    Keys.on(screen, "addSubTask");
    expect(press).toHaveBeenCalledOnce();
    expect(screen.work).toBeNull();
    button.className = "new-sub-task";
    button.outerHTML =
      '<div class="new-sub-task"><input class="capture-input" data-name="sub-task"></div>';
    document.querySelector<HTMLElement>('[data-field="title"]')?.focus();
    expect(Keys.on(screen, "addSubTask").focused).toBe("sub-task");
  });

  it("edit it as one line", () => {
    const screen = Screen.inbox(["One"]).select("One");
    Keys.on(screen, "asText");
    expect(screen.editedAsText).toStrictEqual([screen.ws.task("One").id]);
    expect(screen.focused).toBe("line");
  });

  it("go into the choices of a field", () => {
    const screen = Screen.inbox(["One"]).select("One");
    expect(Keys.on(screen, "due").focused).toBe("first choice");
    expect(screen.openId).toBeNull();
    // Once the task is open, its details have the field.
    screen.controller.workOn(null);
    screen.controller.openTask(screen.ws.task("One").id);
    expect(Keys.on(screen, "due").focused).toBe("first choice");
    expect(screen.work).toBeNull();
  });

  it("say why a field is not there", () => {
    const screen = Keys.on(
      Screen.inbox(["One"]).select("One"),
      "section",
      "assignee",
      "labels",
    );
    expect(screen.said).toStrictEqual([
      "This project has no sections yet.",
      "This project is not shared with anyone.",
      "Save or cancel what you are editing first.",
    ]);
  });

  it("go to the field of the bar for several tasks", () => {
    const screen = Screen.inbox(["One", "Two"]).mark("One", "Two");
    const bar = Bars.withEdit("due");
    document.body.append(bar);
    expect(Keys.on(screen, "due").focused).toBe("bar due");
    expect(screen.openId).toBeNull();
  });

  it("wait for that bar, and let nothing typed meanwhile act on the tasks", async () => {
    const screen = Screen.inbox(["One", "Two"]).mark("One", "Two");
    const pressed = vi.fn();
    document.addEventListener("keydown", pressed);
    const type = (key: string): void => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    };
    Keys.on(screen, "labels");
    type("e");
    expect(pressed).not.toHaveBeenCalled();
    const bar = Bars.withEdit("labels");
    document.body.append(bar);
    await vi.waitFor(() => {
      expect(screen.focused).toBe("bar labels");
    });
    type("e");
    expect(pressed).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", pressed);
  });

  it.each([
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    new MouseEvent("pointerdown", { bubbles: true }),
  ])("stop waiting for it at an Escape or a click", (end) => {
    const screen = Screen.inbox(["One", "Two"]).mark("One", "Two");
    const pressed = vi.fn();
    document.addEventListener("keydown", pressed);
    Keys.on(screen, "labels");
    document.body.dispatchEvent(end);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "e", bubbles: true }),
    );
    expect(pressed).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", pressed);
  });

  it("open its menu", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    const asked = vi.fn();
    document.body.addEventListener("contextmenu", asked, { once: true });
    Keys.on(screen, "taskMenu");
    expect(asked.mock.calls).toMatchObject([
      [{ target: { dataset: { taskId: screen.ws.task("Two").id } } }],
    ]);
  });

  it("open the menu of the details from inside them", () => {
    const screen = Screen.inbox(["One"]);
    screen.controller.openTask(screen.ws.task("One").id);
    document.querySelector<HTMLElement>('[data-field="title"]')?.focus();
    expect(Keys.on(screen, "taskMenu").focused).toBe("title");
    const card = document.createElement("div");
    card.className = "menu-card";
    card.innerHTML = '<button data-name="first of menu"></button>';
    document.querySelector('[data-menu="task"]')?.append(card);
    expect(Keys.on(screen, "taskMenu").focused).toBe("first of menu");
  });

  it("change nothing for a deleted task that was pressed", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two").press("One");
    const one = screen.ws.task("One");
    screen.ws.state = {
      ...screen.ws.state,
      task: new Map([
        ...screen.ws.state.task,
        [one.id, { ...one, deletedAt: one.createdAt }],
      ]),
    };
    Keys.on(screen, "complete");
    expect(screen.said).toStrictEqual([]);
  });
});

describe("shortcuts for the page", () => {
  it.each([
    ["goInbox", { kind: "builtin", id: "inbox" }],
    ["goToday", { kind: "builtin", id: "today" }],
    ["goUpcoming", { kind: "builtin", id: "upcoming" }],
    ["goEverything", { kind: "builtin", id: "everything" }],
    ["goManage", { kind: "manage" }],
    ["notifications", { kind: "notifications" }],
  ] as const)("%s goes there", (action, ref) => {
    expect(Keys.on(Screen.inbox([]), action).navigated).toStrictEqual([ref]);
  });

  it.each([
    ["undo", "undo"],
    ["redo", "redo"],
    ["addTask", "addTask"],
    ["palette", "search"],
    ["help", "listKeys"],
  ] as const)("%s asks the shell", (action, work) => {
    const keys = new Keys(Screen.inbox([]));
    keys.press(action);
    expect(keys.shell[work]).toHaveBeenCalledOnce();
  });

  it("go back a step at a time: the marks, the open task, and the highlight", () => {
    const screen = Screen.inbox(["One"]).select("One").mark("One");
    const { id } = screen.ws.task("One");
    screen.controller.openTask(id);
    Keys.on(screen, "close");
    expect([screen.openId, screen.marks.size]).toStrictEqual([id, 0]);
    Keys.on(screen, "close");
    expect([screen.openId, screen.selected]).toStrictEqual([null, "One"]);
    Keys.on(screen, "close");
    expect(screen.selected).toBeNull();
  });

  it("add a task beside what the keys are at", () => {
    const screen = Screen.inbox(["One", "Two /Jibs"], ["Jibs"]);
    const jibs = { title: "Jibs" };
    const keys = new Keys(screen);
    keys.press("addTask");
    keys.press("previous", "addTask", "previous", "addTask");
    keys.press("previous", "addTask");
    expect(vi.mocked(keys.shell.addTask).mock.calls).toMatchObject([
      [{ task: undefined, group: undefined }],
      [{ group: jibs }],
      [{ task: { title: "Two" }, group: jibs }],
      [{ group: jibs }],
    ]);
  });

  it("go to the project whose heading has the focus, on a page of several", () => {
    const { ws } = Screen.inbox(["One"]);
    const screen = new Screen(ws, { kind: "builtin", id: "everything" });
    ws.run(new ProjectActions(ws.context()).add("Boat", null));
    screen.draw();
    Keys.on(screen, "next", "edit", "next", "next", "next", "edit");
    expect(screen.navigated).toStrictEqual([
      { kind: "builtin", id: "inbox" },
      { kind: "project", id: ws.projectId("Boat") },
    ]);
  });

  it("open the menus of the header, where they are", () => {
    const screen = Screen.inbox([]);
    const more = document.querySelector('[data-menu="more"]');
    assert.ok(more !== null);
    more.innerHTML +=
      '<div class="menu-card"><button data-name="first of more"></button></div>';
    expect(Keys.on(screen, "more").focused).toBe("first of more");
    expect(Keys.on(screen, "display").focused).toBe("first of more");
  });
});

describe("folding a project's heading", () => {
  it("is for the task instead once one is pressed", () => {
    const screen = Screen.inbox(["One", "Two /Jibs"], ["Jibs"]);
    screen.focusHeading("Jibs").press("One");
    Keys.on(screen, "fold");
    expect(screen.titles).toStrictEqual(["One", "Two"]);
    const { ws } = screen;
    const [, group] = screen.view.groups;
    assert.ok(group !== undefined);
    ws.run(new FoldActions(ws.context()).foldGroup(group, true));
    expect(screen.titles).toStrictEqual(["One"]);
  });
});

describe("a press on a task", () => {
  const press = (screen: Screen, title: string, isTap: boolean): void => {
    RowTyping.press(screen.controller, screen.ws.task(title), "list", {
      event: new MouseEvent("click"),
      isTap,
    });
  };

  it("edits its title", () => {
    const screen = Screen.inbox(["One"]);
    press(screen, "One", false);
    expect(screen.work).toMatchObject({
      kind: "title",
      taskId: screen.ws.task("One").id,
    });
    expect(screen.openId).toBeNull();
  });

  it("opens it when it is a tap", () => {
    const screen = Screen.inbox(["One"]);
    press(screen, "One", true);
    expect([screen.openId, screen.work]).toStrictEqual([
      screen.ws.task("One").id,
      null,
    ]);
  });

  it("opens one that is deleted, as there is nothing to edit", () => {
    const screen = Screen.inbox(["One", "Two"]).select("One");
    const { id } = screen.ws.task("One");
    Keys.on(screen, "delete");
    press(screen, "One", false);
    expect(screen.openId).toBe(id);
  });
});

describe("the keys as the open task closes", () => {
  it("go back to its row from a sub-task that only its details show", () => {
    const screen = Screen.inbox(["One"]);
    screen.controller.openTask(screen.ws.task("One").id);
    const other = { ...screen.ws.task("One"), id: "elsewhere" };
    new KeyTargets({ ...screen.scope(), selected: other }).leaveDetails();
    expect(screen.selected).toBe("One");
  });

  it("stay at a task of the list", () => {
    const screen = Screen.inbox(["One", "Two"]).select("Two");
    screen.controller.openTask(screen.ws.task("One").id);
    new KeyTargets(screen.select("Two").scope()).leaveDetails();
    expect(screen.selected).toBe("Two");
  });

  it("leave a sub-task in the details as another page comes", () => {
    document.body.innerHTML = `<aside class="panel"><li data-task-id="a">
      <button id="part"></button></li></aside><button id="other"></button>`;
    document.getElementById("part")?.focus();
    RowTyping.leavePanel();
    expect(document.activeElement).toBe(document.body);
    document.getElementById("other")?.focus();
    RowTyping.leavePanel();
    expect(document.activeElement?.id).toBe("other");
  });
});

describe("KeyTargets", () => {
  it("goes on in the details after a sub-task that only they show, or else from their task", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]);
    const [parent, two, three] = ["One", "Two", "Three"].map((title) =>
      screen.ws.task(title),
    );
    assert.ok(parent !== undefined && two !== undefined && three !== undefined);
    screen.controller.openTask(parent.id);
    document
      .querySelector(".panel")
      ?.insertAdjacentHTML(
        "beforeend",
        `<li data-task-id="${two.id}"></li><li data-task-id="${three.id}"></li>`,
      );
    const scope = { ...screen.scope(), visible: [] };
    new KeyTargets({ ...scope, selected: three }).goOnFrom([three]);
    expect(screen.selected).toBe("Two");
    new KeyTargets({ ...scope, selected: two }).goOnFrom([two, three]);
    expect(screen.selected).toBe("One");
  });

  it("goes on only when the highlighted task is among those completed", () => {
    const screen = Screen.inbox(["One", "Two", "Three"]).select("One");
    new KeyTargets(screen.scope()).goOnFrom([screen.ws.task("Two")]);
    expect(screen.selected).toBe("One");
    new KeyTargets(screen.scope()).goOnFrom([screen.ws.task("One")]);
    expect(screen.selected).toBe("Two");
  });

  it("finds the place a menu opens at by what has the focus", () => {
    const screen = Screen.inbox(["One"]);
    expect(KeyTargets.menuPlace()).toBeNull();
    screen.row("One").querySelector("button")?.focus();
    expect(KeyTargets.menuPlace()).toBe(screen.row("One"));
    screen.controller.openTask(screen.ws.task("One").id);
    document.querySelector<HTMLElement>("[data-field=title]")?.focus();
    expect(KeyTargets.menuPlace()).toBe("panel");
  });
});
