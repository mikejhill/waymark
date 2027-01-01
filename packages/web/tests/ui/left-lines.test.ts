/** @file Tests for new tasks that were left unfinished: where each was typed, and that nothing loses them. */

import { Dates } from "@waymark/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Drafts } from "../../src/ui/drafts.ts";
import { KeptLines } from "../../src/ui/kept-lines.ts";
import { TabHolds } from "../../src/ui/line-holds.ts";
import { LineText } from "../../src/ui/line-text.ts";
import { NewTaskKeys } from "../../src/ui/new-task-keys.ts";

const INBOX = { kind: "builtin", id: "inbox" } as const;
const NOON = { date: Dates.of(2027, 1, 4), minutes: 720 };
const LINE = { text: "Sweep", disabled: [] };

describe("NewTaskKeys", () => {
  it.each([
    [NewTaskKeys.quickAdd, { kind: "quickAdd" }],
    [NewTaskKeys.ofSubTask("t"), { kind: "subTask", taskId: "t" }],
    [NewTaskKeys.below("t"), { kind: "below", taskId: "t" }],
    [NewTaskKeys.inList(INBOX, undefined), { kind: "view", ref: INBOX }],
    [
      NewTaskKeys.inList(INBOX, { projectId: "p", sectionId: "s" }),
      { kind: "view", ref: INBOX },
    ],
    [NewTaskKeys.inCalendar(INBOX, NOON), { kind: "view", ref: INBOX }],
    [Drafts.taskKey("t"), null],
  ])("knows where %s was typed", (key, place) => {
    expect(NewTaskKeys.placeOf(key)).toStrictEqual(place);
  });

  it("knows the day and the time of a line in a calendar", () => {
    const whole = { ...NOON, minutes: null };
    for (const time of [NOON, whole]) {
      const key = NewTaskKeys.inCalendar(INBOX, time);
      expect(NewTaskKeys.timeOf(key, INBOX)).toStrictEqual(time);
      expect(
        NewTaskKeys.timeOf(key, { kind: "builtin", id: "today" }),
      ).toBeNull();
    }
    expect(NewTaskKeys.timeOf(NewTaskKeys.quickAdd, INBOX)).toBeNull();
    const [start = ""] = NewTaskKeys.inCalendar(INBOX, whole).split("2027");
    for (const wrong of ["2027-02-31", "2027-02-03@x", "2027-02-03@1440"]) {
      expect(NewTaskKeys.timeOf(start + wrong, INBOX)).toBeNull();
    }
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

  it("follow what another tab keeps and forgets, but for a line being typed here", () => {
    const [here, there] = [new Drafts("me"), new Drafts("me")];
    const stop = here.follow();
    /** What the browser tells the other tabs. */
    const tell = (key: string, line: string | null): void => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: `waymark.unfinished/me/${key}`,
          newValue: line,
        }),
      );
    };
    const kept = (key: string): string | null =>
      window.localStorage.getItem(`waymark.unfinished/me/${key}`);
    here.keep(NewTaskKeys.quickAdd, LINE);
    const subTask = NewTaskKeys.ofSubTask("t");
    there.keep(subTask, { ...LINE, text: "Dust" });
    tell(subTask, kept(subTask));
    expect(here.leftBehind()?.line.text).toBe("Dust");
    // Neither wrote over what the other kept.
    expect(KeptLines.of("me").map(([key]) => key)).toHaveLength(2);
    here.show(NewTaskKeys.quickAdd);
    KeptLines.forget("me");
    tell(subTask, null);
    tell(NewTaskKeys.quickAdd, null);
    expect(here.leftBehind()).toBeNull();
    expect(here.of(subTask)).toBe(Drafts.nothing);
    expect(here.of(NewTaskKeys.quickAdd)).toBe(LINE);
    stop();
    tell(subTask, "{}");
    expect(here.leftBehind()).toBeNull();
  });

  it.each([["told", "done"] as const, ["done", "told"] as const])(
    "keep what another tab typed since when the line here is done with: %s, then %s",
    (...order) => {
      const key = NewTaskKeys.ofSubTask("t");
      const here = new Drafts("me");
      here.keep(key, LINE);
      const hide = here.show(key);
      const stop = here.follow();
      new Drafts("me").keep(key, { ...LINE, text: "Dust the shelves" });
      const steps = {
        // The browser tells this tab sooner or later.
        told: (): void => {
          window.dispatchEvent(
            new StorageEvent("storage", {
              key: `waymark.unfinished/me/${key}`,
            }),
          );
        },
        done: (): void => {
          here.keep(key, Drafts.nothing);
        },
      };
      for (const step of order) {
        steps[step]();
      }
      expect(here.of(key)).toBe(Drafts.nothing);
      expect(KeptLines.at("me", key)?.text).toBe("Dust the shelves");
      hide();
      expect(here.of(key).text).toBe("Dust the shelves");
      stop();
    },
  );

  it("go on where they were typed, or else in another line", () => {
    const drafts = new Drafts();
    const key = NewTaskKeys.ofSubTask("t");
    const asked = vi.fn<() => void>();
    const stop = drafts.subscribeAsked(asked);
    drafts.keep(key, LINE);
    drafts.askFor(key);
    expect(asked).toHaveBeenCalledOnce();
    expect(drafts.takeAsked(() => false)).toBeNull();
    expect(drafts.takeAsked((each) => each === key)).toBe(key);
    expect(drafts.takeAsked(() => true)).toBeNull();
    stop();
    expect(drafts.move(key, NewTaskKeys.quickAdd)).toBe(true);
    expect(drafts.of(NewTaskKeys.quickAdd)).toBe(LINE);
    expect(drafts.move(key, NewTaskKeys.quickAdd)).toBe(false);
    // One that is there already changes places with it.
    const other = { ...LINE, text: "Dust" };
    drafts.keep(key, other);
    expect(drafts.move(key, NewTaskKeys.quickAdd)).toBe(true);
    expect(drafts.of(NewTaskKeys.quickAdd)).toBe(other);
    expect(drafts.of(key)).toBe(LINE);
  });

  it("are gone here too once their line is closed, if another tab added or discarded them", () => {
    const [here, there] = [new Drafts("me"), new Drafts("me")];
    here.keep(NewTaskKeys.quickAdd, LINE);
    const stop = here.follow();
    const key = `waymark.unfinished/me/${NewTaskKeys.quickAdd}`;
    const tell = (): void => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    };
    const hide = here.show(NewTaskKeys.quickAdd);
    there.keep(NewTaskKeys.quickAdd, { ...LINE, text: "Sweep up" });
    there.keep(NewTaskKeys.quickAdd, Drafts.nothing);
    tell();
    expect(here.of(NewTaskKeys.quickAdd)).toBe(LINE);
    // The line says again how it is, but nobody typed.
    here.keep(NewTaskKeys.quickAdd, { ...LINE });
    hide();
    expect(here.leftBehind()).toBeNull();
    // What is typed after that is newer.
    const hideAgain = here.show(NewTaskKeys.quickAdd);
    tell();
    here.keep(NewTaskKeys.quickAdd, LINE);
    hideAgain();
    expect(here.leftBehind()?.line).toBe(LINE);
    // And so is what is there by the time another tab's older change is told.
    tell();
    expect(here.leftBehind()?.line).toStrictEqual(LINE);
    stop();
  });

  it("do not come back to the device after signing out", () => {
    const drafts = new Drafts("me");
    drafts.keep(NewTaskKeys.ofSubTask("t"), LINE);
    KeptLines.forget("me");
    drafts.move(NewTaskKeys.ofSubTask("t"), NewTaskKeys.quickAdd);
    expect(window.localStorage).toHaveLength(0);
    // Whoever signs in next keeps theirs.
    new Drafts("me").keep(NewTaskKeys.quickAdd, LINE);
    expect(KeptLines.of("me")).toHaveLength(1);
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

/** The locks of a browser, for one name at a time. */
class Locks {
  readonly #waiting: (() => void)[] = [];
  #held = 0;

  /** Hold it with others, or wait to have it alone. */
  async request<T>(
    _name: string,
    ...rest:
      readonly [{ readonly mode: "shared" }, () => T] | readonly [() => T]
  ): Promise<Awaited<T>> {
    const isShared = rest.length === 2;
    const work = rest.length === 2 ? rest[1] : rest[0];
    if (!isShared && this.#held > 0) {
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    }
    this.#held += 1;
    try {
      return await work();
    } finally {
      this.#held -= 1;
      if (this.#held === 0) {
        for (const resolve of this.#waiting.splice(0)) {
          resolve();
        }
      }
    }
  }
}

describe("lines on the screen of another tab", () => {
  const key = NewTaskKeys.quickAdd;
  /** Let what waits for a lock go on. */
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  };

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("navigator", { locks: new Locks() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("are not left behind until they are gone from there", async () => {
    const [here, there] = [
      new Drafts("me", TabHolds.of("me")),
      new Drafts("me", TabHolds.of("me")),
    ];
    const stop = here.follow();
    const hide = there.show(key);
    there.keep(key, LINE);
    window.dispatchEvent(
      new StorageEvent("storage", { key: `waymark.unfinished/me/${key}` }),
    );
    await settle();
    expect(here.leftBehind()).toBeNull();
    // Nor in a tab that is opened meanwhile.
    const late = new Drafts("me", TabHolds.of("me"));
    await settle();
    expect(late.leftBehind()).toBeNull();
    // Nor while one of two tabs that showed it still does.
    here.show(key)();
    await settle();
    expect(here.leftBehind()).toBeNull();
    hide();
    await settle();
    expect(here.leftBehind()?.line).toStrictEqual(LINE);
    expect(late.leftBehind()?.line).toStrictEqual(LINE);
    // Opened again there, without a change to it, it is not left behind any more.
    const hideAgain = there.show(key);
    await vi.waitFor(() => {
      expect(here.leftBehind()).toBeNull();
    });
    hideAgain();
    await vi.waitFor(() => {
      expect(here.leftBehind()?.line).toStrictEqual(LINE);
    });
    stop();
  });

  it("are left behind at once where the browser has no locks", () => {
    vi.stubGlobal("navigator", {});
    new Drafts("me").keep(key, LINE);
    const drafts = new Drafts("me", TabHolds.of("me"));
    drafts.show(key)();
    expect(drafts.leftBehind()?.line).toStrictEqual(LINE);
  });
});

describe("files that arrive late", () => {
  const photo = { id: "f", name: "photo.png", type: "image/png", size: 3 };

  it("go along with the line that was left", () => {
    const drafts = new Drafts();
    drafts.keep(NewTaskKeys.quickAdd, LINE);
    expect(drafts.attach(NewTaskKeys.quickAdd, photo)).toBe(true);
    expect(drafts.of(NewTaskKeys.quickAdd).files).toStrictEqual([photo]);
  });

  it("are refused once the line is done with, or on the screen again", () => {
    const drafts = new Drafts();
    expect(drafts.attach(NewTaskKeys.quickAdd, photo)).toBe(false);
    drafts.keep(NewTaskKeys.quickAdd, LINE);
    drafts.show(NewTaskKeys.quickAdd);
    expect(drafts.attach(NewTaskKeys.quickAdd, photo)).toBe(false);
  });
});

describe("KeptLines", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("forgets one person's lines, or everyone's, and nothing else", () => {
    window.localStorage.setItem("other", "stays");
    for (const each of ["me", "you"]) {
      KeptLines.keep(each, "quick-add", LINE);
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
    "[]",
    '{"at": 1}',
    '{"at": 1, "line": null}',
    '{"line": {"text": "a", "disabled": []}}',
    '{"at": 1, "line": {"text": 1, "disabled": []}}',
    '{"at": 1, "line": {"text": "a", "disabled": ["b"]}}',
    '{"at": 1, "line": {"text": "a", "disabled": [], "subTasks": 12}}',
    '{"at": 1, "line": {"text": "a", "disabled": [], "description": 1}}',
    '{"at": 1, "line": {"text": "a", "disabled": [], "picks": []}}',
    '{"at": 1, "line": {"text": "a", "disabled": [], "picks": {"reminders": 12}}}',
    '{"at": 1, "line": {"text": "a", "disabled": [], "picks": {"tint": "red"}}}',
  ])("reads %s as nothing", (kept) => {
    KeptLines.keep("me", "quick-add", LINE);
    const key = window.localStorage.key(0) ?? "";
    window.localStorage.setItem(key, kept);
    expect(KeptLines.of("me")).toStrictEqual([]);
  });

  it("reads back what was picked", () => {
    const line = { ...LINE, picks: { priority: 1, labels: ["home"] } } as const;
    KeptLines.keep("me", "quick-add", line);
    expect(KeptLines.at("me", "quick-add")).toStrictEqual(line);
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
    // As after pasting "red" and a break before "shoes".
    field.value = "Buy red\nshoes";
    field.setSelectionRange(8, 8);
    expect(LineText.of(field)).toStrictEqual({
      value: "Buy red shoes",
      caret: 8,
    });
    // And after pasting a break and "red" there.
    field.value = "Buy \nred shoes";
    field.setSelectionRange(9, 9);
    expect(LineText.of(field)).toStrictEqual({
      value: "Buy red shoes",
      caret: 8,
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
    // Choosing a character is not Enter.
    expect(
      LineText.isEnter(
        new InputEvent("beforeinput", {
          inputType: "insertLineBreak",
          isComposing: true,
        }),
      ),
    ).toBe(false);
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
