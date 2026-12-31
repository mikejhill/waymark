/** @file Tests for which key presses are shortcuts, and which are for what has the focus. */

import { beforeEach, describe, expect, it } from "vitest";

import { KeyEvents } from "../../src/ui/key-events.ts";
import { Pointing } from "../../src/ui/Pointing.tsx";
import { SaveKey } from "../../src/ui/save-key.ts";
import type { ShortcutAction } from "../../src/workspace/index.ts";

/** Presses keys on a page. */
class Presses {
  readonly #pointing = new Pointing(() => undefined);

  /** A press of a key on what a selector finds. */
  static on(
    selector: string,
    key: string,
    held: KeyboardEventInit = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...held,
    });
    document.querySelector(selector)?.dispatchEvent(event);
    return event;
  }

  /** What a press asks for. */
  action(event: KeyboardEvent, afterG = false): ShortcutAction | null {
    return KeyEvents.actionOf(event, afterG, this.#pointing);
  }

  /** Move the mouse onto the row. */
  point(): void {
    const target = document.querySelector("[data-task-id]");
    const move: unknown = Object.create(
      new MouseEvent("pointermove"),
      Object.getOwnPropertyDescriptors({
        pointerType: "mouse",
        clientX: 5,
        clientY: 5,
        target,
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- jsdom has no pointer events; this has all that is read
    this.#pointing.follow(move as PointerEvent);
  }
}

describe("KeyEvents", () => {
  let presses: Presses;

  beforeEach(() => {
    presses = new Presses();
    document.body.innerHTML = `
      <p id="page"></p>
      <input id="field"><div id="editable" contenteditable="true"></div>
      <form><button id="in-form"></button></form>
      <div class="menu"><button id="opener"></button><div class="menu-card"></div></div>
      <a id="link" href="#x"></a>
      <li data-task-id="t"><button class="task-body" id="row"></button><button id="due"></button></li>`;
  });

  it.each([
    ["Delete", {}, "delete"],
    ["k", { ctrlKey: true }, "palette"],
    ["k", { metaKey: true }, "palette"],
    ["F10", { shiftKey: true }, null],
    ["Delete", { altKey: true }, null],
    ["ArrowLeft", { metaKey: true }, null],
  ] as const)("%s with %o is %s on the page", (key, held, action) => {
    expect(presses.action(Presses.on("#page", key, held))).toBe(action);
  });

  it("takes a letter for a capital by Shift, and not by Caps Lock", () => {
    const pressed = (key: string, shiftKey: boolean): ShortcutAction | null =>
      presses.action(Presses.on("#page", key, { shiftKey }));
    expect(pressed("Q", false)).toBe("addTask");
    expect(pressed("q", true)).toBe("addSubTask");
    expect(pressed("D", false)).toBe("due");
    expect(pressed("?", true)).toBe("help");
    expect(KeyEvents.isPrefix(Presses.on("#page", "G"))).toBe(true);
  });

  it("leaves every key but Search to fields and forms", () => {
    for (const at of ["#field", "#in-form"]) {
      expect(presses.action(Presses.on(at, "Delete"))).toBeNull();
      expect(presses.action(Presses.on(at, "k", { ctrlKey: true }))).toBe(
        "palette",
      );
    }
  });

  it("searches with a slash wherever that types nothing", () => {
    document.body.innerHTML = `<input id="text"><textarea id="long"></textarea>
      <input id="box" type="checkbox"><select id="choice"></select>`;
    for (const [at, action] of [
      ["#text", null],
      ["#long", null],
      ["#box", "palette"],
      ["#choice", "palette"],
    ] as const) {
      expect(presses.action(Presses.on(at, "/"))).toBe(action);
    }
  });

  it("leaves the keys to an open menu, and to what took them", () => {
    expect(presses.action(Presses.on("#opener", "Delete"))).toBeNull();
    const taken = Presses.on("#page", "Delete");
    taken.preventDefault();
    expect(presses.action(taken)).toBeNull();
  });

  it("leaves Enter to a control, but not to a task's row", () => {
    expect(presses.action(Presses.on("#link", "Enter"))).toBeNull();
    expect(presses.action(Presses.on("#due", "Enter"))).toBeNull();
    expect(presses.action(Presses.on("#row", "Enter"))).toBe("edit");
    expect(presses.action(Presses.on("#page", "Enter"))).toBe("edit");
  });

  it("gives Enter to the task pointed at since", () => {
    presses.point();
    expect(presses.action(Presses.on("#due", "Enter"))).toBe("edit");
    expect(presses.action(Presses.on("#link", "Enter"))).toBeNull();
  });

  it("takes the arrows from a line for a new task while it is empty", () => {
    document.body.innerHTML = `
      <div data-add-stop="s"><div class="add-line"><form class="capture">
        <div class="capture-field"><div class="capture-text"><textarea class="capture-input" id="line"></textarea></div></div>
      </form></div></div>`;
    expect(presses.action(Presses.on("#line", "ArrowDown"))).toBe("next");
    expect(presses.action(Presses.on("#line", "ArrowUp"))).toBe("previous");
    expect(presses.action(Presses.on("#line", "ArrowLeft"))).toBeNull();
    expect(
      presses.action(Presses.on("#line", "ArrowDown", { ctrlKey: true })),
    ).toBeNull();
    const line = document.querySelector<HTMLTextAreaElement>("#line");
    line?.append("Sweep");
    expect(presses.action(Presses.on("#line", "ArrowDown"))).toBeNull();
  });

  it("goes to a place with two keys, outside of fields", () => {
    expect(KeyEvents.isPrefix(Presses.on("#page", "g"))).toBe(true);
    expect(KeyEvents.isPrefix(Presses.on("#field", "g"))).toBe(false);
    expect(
      KeyEvents.isPrefix(Presses.on("#page", "g", { ctrlKey: true })),
    ).toBe(false);
    expect(presses.action(Presses.on("#page", "t"), true)).toBe("goToday");
  });

  it("does what is once done only once while a key is held", () => {
    const held = Presses.on("#page", "Delete", { repeat: true });
    expect(KeyEvents.isRepeated(held, "delete")).toBe(true);
    expect(KeyEvents.isRepeated(held, "next")).toBe(false);
    expect(KeyEvents.isRepeated(Presses.on("#page", "Delete"), "delete")).toBe(
      false,
    );
  });
});

describe("SaveKey", () => {
  it.each([
    ["Enter", { ctrlKey: true }, true],
    ["Enter", { metaKey: true }, true],
    ["Enter", {}, false],
    ["s", { ctrlKey: true }, false],
  ] as const)("%s with %o saves: %s", (key, held, saves) => {
    const event = new KeyboardEvent("keydown", { key, ...held });
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- React's event has the same keys
    const pressed = event as unknown as Parameters<typeof SaveKey.isPressed>[0];
    expect(SaveKey.isPressed(pressed)).toBe(saves);
  });
});
