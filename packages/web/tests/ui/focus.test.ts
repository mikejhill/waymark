/** @file Tests for where the focus goes: through cards, headings, and rows, and back after typing. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { CardArrows } from "../../src/ui/card-arrows.ts";
import { FocusReturns } from "../../src/ui/focus-returns.ts";
import { Headings } from "../../src/ui/headings.ts";
import { PageKeys } from "../../src/ui/page-keys.ts";
import { Reach } from "../../src/ui/reach.ts";
import { People } from "../../src/workspace/index.ts";
import { Workspace, Workspaces } from "../workspace-fixtures.ts";

/** Reads and moves the focus by ids. */
class Focus {
  /** The id of what has it. */
  static get at(): string {
    return document.activeElement?.id ?? "";
  }

  /** Give it to an element. */
  static to(id: string): void {
    document.getElementById(id)?.focus();
  }

  /** Press a key where it is; returns whether something took the key. */
  static press(
    key: string,
    handle: (event: KeyboardEvent) => void,
    held: KeyboardEventInit = {},
  ): boolean {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...held,
    });
    document.body.addEventListener("keydown", handle, { once: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }
}

describe("CardArrows", () => {
  beforeEach(() => {
    document.body.innerHTML = `<div class="menu-card">
      <button id="a"></button><input type="checkbox" id="b"><input id="c"></div>`;
  });

  it.each([
    ["", "ArrowDown", "a"],
    ["", "ArrowUp", "c"],
    ["a", "ArrowDown", "b"],
    ["a", "ArrowUp", "c"],
    ["b", "ArrowDown", "c"],
    ["b", "Enter", "b"],
    // A field's arrows move its caret.
    ["c", "ArrowDown", "c"],
  ])("from '%s', %s goes to %s", (from, key, to) => {
    Focus.to(from);
    Focus.press(key, (event) => {
      CardArrows.move(event, document.querySelector(".menu-card"));
    });
    expect(Focus.at).toBe(to);
  });

  it("does nothing without a card", () => {
    const taken = Focus.press("ArrowDown", (event) => {
      CardArrows.move(event, null);
    });
    expect(taken).toBe(false);
  });
});

describe("FocusReturns", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<button id="a"></button><button id="b"></button>`;
  });

  it("brings the focus back", () => {
    FocusReturns.soon(() => {
      Focus.to("a");
    });
    vi.runAllTimers();
    expect(Focus.at).toBe("a");
  });

  it("does not when something else had it since, even for a moment", () => {
    FocusReturns.soon(() => {
      Focus.to("a");
    }, 50);
    Focus.to("b");
    document.getElementById("b")?.blur();
    vi.runAllTimers();
    expect(Focus.at).toBe("");
  });

  it("does not take it from what has it already", () => {
    Focus.to("b");
    FocusReturns.soon(() => {
      Focus.to("a");
    });
    vi.runAllTimers();
    expect(Focus.at).toBe("b");
  });
});

describe("Headings", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <h2 data-heading-stop="s1" id="heading" tabindex="-1"><button id="in"></button></h2>
      <button id="out"></button>`;
  });

  it("tells a heading with the focus from one around it", () => {
    Focus.to("in");
    expect([Headings.focused(), Headings.around()]).toStrictEqual([null, "s1"]);
    Headings.land("s1");
    expect([Headings.focused(), Headings.around()]).toStrictEqual(["s1", "s1"]);
    Focus.to("out");
    expect([Headings.focused(), Headings.around()]).toStrictEqual([null, null]);
  });

  it("takes the focus only from a heading", () => {
    Headings.land("s1");
    Headings.leave();
    expect(Focus.at).toBe("");
    Focus.to("out");
    Headings.leave();
    expect(Focus.at).toBe("out");
    Headings.land("gone");
    expect(Focus.at).toBe("out");
  });
});

describe("PageKeys", () => {
  let page: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = `<button id="out"></button><input id="field"><main class="view"></main>`;
    page = document.querySelector("main") ?? document.body;
    Object.defineProperties(page, {
      clientHeight: { value: 100 },
      scrollHeight: { value: 1000 },
    });
    page.scrollTop = 200;
  });

  it.each([
    ["Home", 0],
    ["End", 1000],
    ["a", 200],
  ])("%s scrolls to %i", (key, to) => {
    Focus.to("out");
    const taken = Focus.press(key, (event) => {
      PageKeys.scroll(event);
    });
    expect(page.scrollTop).toBe(to);
    expect(taken).toBe(key !== "a");
  });

  it.each([
    [1, 290],
    [-1, 110],
  ] as const)("turns the page by %i to %i", (step, to) => {
    PageKeys.turn(step);
    expect(page.scrollTop).toBe(to);
  });

  it("leaves the keys to a field, to shortcuts, and to a page without a list", () => {
    const scroll = (event: KeyboardEvent): void => {
      PageKeys.scroll(event);
    };
    expect(Focus.press("End", scroll, { shiftKey: true })).toBe(false);
    Focus.to("field");
    expect(Focus.press("End", scroll)).toBe(false);
    page.remove();
    Focus.to("out");
    expect(Focus.press("End", scroll)).toBe(false);
  });
});

describe("Reach", () => {
  it("opens a closed menu, and goes into it", () => {
    document.body.innerHTML = `<div class="view-actions"><div data-menu="display">
      <button aria-expanded="false" id="opener"></button></div></div>`;
    const menu = document.querySelector("[data-menu]");
    document.getElementById("opener")?.addEventListener("click", () => {
      menu?.insertAdjacentHTML(
        "beforeend",
        '<div class="menu-card"><select id="first"></select></div>',
      );
    });
    expect(Reach.header("display")).toBe(true);
    expect(Focus.at).toBe("first");
    expect(Reach.header("more")).toBe(false);
  });

  it.each([
    ["goes into a menu once its choices come", "opener", "first"],
    ["stays away from a menu that was left before its choices came", "a", "a"],
  ])("%s", async (_name, movesTo, ends) => {
    document.body.innerHTML = `<button id="a"></button>
      <div class="view-actions"><div data-menu="more">
      <button aria-expanded="true" id="opener"></button>
      <div class="menu-card"></div></div></div>`;
    Reach.header("more");
    expect(Focus.at).toBe("opener");
    Focus.to(movesTo);
    document
      .querySelector(".menu-card")
      ?.insertAdjacentHTML("beforeend", '<button id="first"></button>');
    await Promise.resolve();
    expect(Focus.at).toBe(ends);
  });

  it("asks for the menu of what has the focus, or of the open task", () => {
    document.body.innerHTML = `<button id="a"></button><div class="panel">
      <div data-menu="task"><button aria-expanded="true"></button>
        <div class="menu-card"><button id="first"></button></div></div></div>`;
    const asked = vi.fn();
    document.getElementById("a")?.addEventListener("contextmenu", asked);
    Focus.to("a");
    Reach.menu(null);
    expect(asked).toHaveBeenCalledOnce();
    Reach.menu("not in this list");
    expect(Focus.at).toBe("first");
  });

  it("says why a sub-task cannot go elsewhere, and what a reader cannot do", () => {
    const ws = Workspaces.team();
    const task = ws.task("Pack");
    expect(
      Reach.whyAbsent(ws.state, { ...task, parentId: "t" }, "project"),
    ).toBe("A sub-task is always in the same place as its parent task.");
    vi.spyOn(People.prototype, "mayEdit").mockReturnValue(false);
    expect(Reach.whyAbsent(new Workspace().state, task, "due")).toBe(
      "You can view this task but not edit it.",
    );
  });
});
