/** @file Tests for new tasks that were left unfinished: where each was typed, and that nothing loses them. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Drafts } from "../../src/ui/drafts.ts";
import { KeptLines } from "../../src/ui/kept-lines.ts";
import { LineText } from "../../src/ui/line-text.ts";
import { NewTaskKeys } from "../../src/ui/new-task-keys.ts";

const INBOX = { kind: "builtin", id: "inbox" } as const;
const LINE = { text: "Sweep", disabled: [] };

describe("NewTaskKeys", () => {
  it.each([
    [NewTaskKeys.quickAdd, { kind: "quickAdd" }],
    [NewTaskKeys.ofSubTask("t"), { kind: "subTask", taskId: "t" }],
    [NewTaskKeys.inList(INBOX, undefined), { kind: "view", ref: INBOX }],
    [
      NewTaskKeys.inList(INBOX, { projectId: "p", sectionId: "s" }),
      { kind: "view", ref: INBOX },
    ],
    [NewTaskKeys.inCalendar(INBOX), { kind: "view", ref: INBOX }],
    [Drafts.taskKey("t"), null],
  ])("knows where %s was typed", (key, place) => {
    expect(NewTaskKeys.placeOf(key)).toStrictEqual(place);
  });

  it("keeps the lines of two sections of a list apart", () => {
    const [one, other] = ["a", "b"].map((sectionId) =>
      NewTaskKeys.inList(INBOX, { projectId: "p", sectionId }),
    );
    expect(one).not.toBe(other);
  });
});

describe("Drafts of new tasks", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("are left behind only while their line is not on the screen", () => {
    const drafts = new Drafts("me");
    const told = vi.fn<() => void>();
    const stop = drafts.subscribe(told);
    const hide = drafts.show(NewTaskKeys.quickAdd);
    drafts.keep(NewTaskKeys.quickAdd, LINE);
    expect(drafts.leftBehind()).toBeNull();
    expect(told).not.toHaveBeenCalled();
    hide();
    expect(drafts.leftBehind()).toStrictEqual({
      key: NewTaskKeys.quickAdd,
      line: LINE,
    });
    expect(told).toHaveBeenCalledOnce();
    stop();
    drafts.keep(NewTaskKeys.quickAdd, Drafts.nothing);
    expect(drafts.leftBehind()).toBeNull();
    expect(told).toHaveBeenCalledOnce();
  });

  it("are on the screen until the last of their lines is gone", () => {
    const drafts = new Drafts();
    const key = NewTaskKeys.ofSubTask("t");
    const hides = [drafts.show(key), drafts.show(key)];
    drafts.keep(key, LINE);
    hides[0]?.();
    expect(drafts.leftBehind()).toBeNull();
    hides[1]?.();
    expect(drafts.leftBehind()?.key).toBe(key);
  });

  it("name the one typed in last first, and never a line that edits a task", () => {
    const drafts = new Drafts("me");
    drafts.keep(NewTaskKeys.quickAdd, LINE);
    drafts.keep(NewTaskKeys.ofSubTask("t"), LINE);
    drafts.keep(NewTaskKeys.quickAdd, { ...LINE, text: "Sweep up" });
    drafts.keep(Drafts.taskKey("t"), LINE);
    expect(drafts.leftBehind()?.line.text).toBe("Sweep up");
  });

  it("are there again when the app starts, for the same person only", () => {
    new Drafts("me").keep(NewTaskKeys.quickAdd, LINE);
    new Drafts("me").keep(Drafts.taskKey("t"), LINE);
    expect(new Drafts("me").leftBehind()?.line).toStrictEqual(LINE);
    expect(new Drafts("me").of(Drafts.taskKey("t"))).toBe(Drafts.nothing);
    expect(new Drafts("you").leftBehind()).toBeNull();
    expect(new Drafts().leftBehind()).toBeNull();
  });

  it.each([
    [{ text: "#Inbox Sweep" }, "Sweep"],
    [{ text: "#Inbox /Now @home Sweep #up" }, "Sweep #up"],
    [{ text: "#Inbox " }, "#Inbox"],
    [{ text: "", description: "Under the bed" }, "Under the bed"],
    [{ text: " ", subTasks: ["", "Beds"] }, "Beds"],
    [{ text: "" }, "Without a title"],
  ])("a line with %o is called %s", (rest, name) => {
    expect(Drafts.nameOf({ disabled: [], ...rest })).toBe(name);
  });
});

describe("KeptLines", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("forgets one person's lines, or everyone's, and nothing else", () => {
    window.localStorage.setItem("other", "stays");
    for (const each of ["me", "you"]) {
      KeptLines.keep(each, [["quick-add", LINE]]);
    }
    KeptLines.forget("me");
    expect(KeptLines.of("me")).toStrictEqual([]);
    expect(KeptLines.of("you")).toHaveLength(1);
    KeptLines.forget(null);
    expect(KeptLines.of("you")).toStrictEqual([]);
    expect(window.localStorage.getItem("other")).toBe("stays");
  });

  it.each([
    "nonsense",
    "{}",
    "[1]",
    '[["a"]]',
    '[["a", null]]',
    '[["a", {"text": 1}]]',
  ])("reads %s as nothing", (kept) => {
    KeptLines.keep("me", [["quick-add", LINE]]);
    const key = window.localStorage.key(0) ?? "";
    window.localStorage.setItem(key, kept);
    expect(KeptLines.of("me")).toStrictEqual([]);
  });

  it("goes on without storage", () => {
    const refuse = (): never => {
      throw new Error("Storage is off");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "key").mockImplementation(refuse);
    window.localStorage["one"] = "1";
    const drafts = new Drafts("me");
    drafts.keep(NewTaskKeys.quickAdd, LINE);
    KeptLines.forget("me");
    expect(drafts.leftBehind()?.line).toBe(LINE);
    vi.restoreAllMocks();
  });
});

describe("LineText", () => {
  it("joins pasted lines, with the caret where it was", () => {
    const field = document.createElement("textarea");
    field.value = "one\n two\nthree";
    field.setSelectionRange(8, 8);
    expect(LineText.of(field)).toStrictEqual({
      value: "one two three",
      caret: 7,
    });
    field.value = "plain";
    field.setSelectionRange(2, 2);
    expect(LineText.of(field)).toStrictEqual({ value: "plain", caret: 2 });
  });

  it("knows Enter from a keyboard that sends no key", () => {
    const typed = (inputType: string): boolean =>
      LineText.isEnter(new InputEvent("beforeinput", { inputType }));
    expect(typed("insertLineBreak")).toBe(true);
    expect(typed("insertParagraph")).toBe(true);
    expect(typed("insertText")).toBe(false);
    expect(LineText.isEnter(new Event("input"))).toBe(false);
  });

  it("keeps an arrow in a line of several rows until the caret is at its end", () => {
    const field = document.createElement("textarea");
    document.body.append(field);
    field.style.lineHeight = "20px";
    field.value = "a line of several rows";
    Object.defineProperty(field, "scrollHeight", {
      configurable: true,
      value: 60,
    });
    field.setSelectionRange(5, 5);
    expect(LineText.staysIn(field, "ArrowDown")).toBe(true);
    expect(LineText.staysIn(field, "ArrowUp")).toBe(true);
    expect(LineText.staysIn(field, "Enter")).toBe(false);
    field.setSelectionRange(0, 0);
    expect(LineText.staysIn(field, "ArrowUp")).toBe(false);
    field.setSelectionRange(22, 22);
    expect(LineText.staysIn(field, "ArrowDown")).toBe(false);
    Object.defineProperty(field, "scrollHeight", { value: 20 });
    field.setSelectionRange(5, 5);
    expect(LineText.staysIn(field, "ArrowDown")).toBe(false);
    field.remove();
  });
});
