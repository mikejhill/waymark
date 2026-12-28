/** @file Tests for where something dragged lands, and what its row slides from. */

import assert from "node:assert/strict";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GroupDrops } from "../../src/ui/group-drops.ts";
import { Motion } from "../../src/ui/motion.ts";
import { PlaceDrags } from "../../src/ui/place-drags.ts";
import { SectionDrags } from "../../src/ui/section-drags.ts";
import { Slides } from "../../src/ui/slides.ts";
import { DRAG_TYPE } from "../../src/ui/TaskRow.tsx";
import { ReactEvents } from "./react-events.ts";
import { Screen } from "./screen.ts";

/** Finds elements of the page. */
class Page {
  /** The element that a selector finds. */
  static at(selector: string): HTMLElement {
    const found = document.querySelector<HTMLElement>(selector);
    assert.ok(found !== null);
    return found;
  }
}

describe("GroupDrops", () => {
  let screen: Screen;

  beforeEach(() => {
    screen = Screen.inbox(["One", "Two", "Three"]);
    for (const [index, title] of screen.titles.entries()) {
      ReactEvents.place(screen.row(title), index * 20);
    }
  });

  it.each([
    ["One", 5, "One"],
    ["One", 15, "Two"],
    ["Three", 55, null],
  ])("over %s at %i lands before %s", (title, y, before) => {
    const [group] = screen.view.groups;
    assert.ok(group !== undefined);
    const drag = ReactEvents.drag(screen.row(title), { y });
    const id = before === null ? null : screen.ws.task(before).id;
    expect(GroupDrops.beforeIdOf(drag, group)).toBe(id);
    expect(
      GroupDrops.beforeIdOf(ReactEvents.drag(document.body, { y }), group),
    ).toBeNull();
  });
});

describe("PlaceDrags", () => {
  let screen: Screen;

  beforeEach(() => {
    screen = Screen.inbox(["One"]);
    document.body.innerHTML = `
      <li class="place-row" id="inbox"><a href="#/inbox"></a></li>
      <li class="place-row" id="a" data-item="project/p1" data-depth="0"><a href="#/project/p1"></a></li>
      <li class="place-row" id="b" data-item="project/p2" data-depth="1"><a href="#/project/p2"></a></li>
      <li class="place-row" id="c" data-item="label/l1" data-depth="0"><a href="#/label/home"></a></li>
      <li class="place-row" id="trash"><a href="#/trash"></a></li>`;
    for (const row of document.querySelectorAll("li")) {
      ReactEvents.place(row, 0);
    }
  });

  it("knows the row of a place, and whether it has an order", () => {
    const row = PlaceDrags.rowAt(Page.at("#a a"));
    expect(row?.id).toBe("a");
    expect(PlaceDrags.itemOf(row)).toStrictEqual({ kind: "project", id: "p1" });
    expect(PlaceDrags.itemOf(Page.at("#inbox"))).toBeNull();
    expect(PlaceDrags.rowAt(window)).toBeNull();
  });

  it("puts what goes after a project after everything in it", () => {
    expect(PlaceDrags.lastUnder(Page.at("#a")).id).toBe("b");
    expect(PlaceDrags.lastUnder(Page.at("#c")).id).toBe("c");
  });

  it.each([
    ["#a", "project", 5, "before"],
    ["#a", "project", 15, "after"],
    ["#c", "project", 5, null],
    ["#inbox", "label", 5, null],
  ])("on %s a dragged %s at %i lands %s", (at, kind, y, landing) => {
    const types = [`${PlaceDrags.placeType}${kind}`];
    const drag = ReactEvents.drag(Page.at(at), { y, types });
    expect(PlaceDrags.landingOf(drag, Page.at(at))).toBe(landing);
  });

  it("takes tasks only where they can go, and nothing it does not know", () => {
    const drag = ReactEvents.drag(document.body, { types: [DRAG_TYPE] });
    expect(PlaceDrags.landingOf(drag, Page.at("#inbox"))).toBe("into");
    expect(PlaceDrags.landingOf(drag, Page.at("#trash"))).toBeNull();
    const file = ReactEvents.drag(document.body, { types: ["Files"] });
    expect(PlaceDrags.landingOf(file, Page.at("#a"))).toBeNull();
  });

  it("puts dropped tasks in a place, or says why not", () => {
    const { controller, ws, said } = screen;
    const { id } = ws.task("One");
    PlaceDrags.dropTask(controller, `${id}|x`, {
      kind: "builtin",
      id: "today",
    });
    expect(ws.task("One").due).not.toBeNull();
    PlaceDrags.dropTask(controller, id, { kind: "project", id: "gone" });
    PlaceDrags.dropTask(controller, "gone", { kind: "builtin", id: "today" });
    expect(said).toHaveLength(2);
  });
});

describe("SectionDrags", () => {
  it("says which project a section is in", () => {
    expect(SectionDrags.typeIn("P1")).toBe(
      "application/x-waymark-section-in-p1",
    );
    const { ws } = Screen.inbox([]);
    expect(
      SectionDrags.projectRef(ws.state, ws.projectId("Inbox")),
    ).toStrictEqual({ kind: "builtin", id: "inbox" });
    expect(SectionDrags.projectRef(ws.state, "p1")).toStrictEqual({
      kind: "project",
      id: "p1",
    });
  });

  it("finds the half of the section under the pointer", () => {
    document.body.innerHTML = `<div data-section-group="s"><b></b></div>`;
    const drag = ReactEvents.drag(Page.at("b"), { x: 60, y: 5 });
    const group = SectionDrags.groupAt(drag);
    assert.ok(group !== null);
    ReactEvents.place(group, 0);
    expect(SectionDrags.isLater(drag, group, false)).toBe(false);
    expect(SectionDrags.isLater(drag, group, true)).toBe(true);
    expect(SectionDrags.groupAt(ReactEvents.drag(window, {}))).toBeNull();
  });
});

describe("Slides", () => {
  const box = (top: number): DOMRect => new DOMRect(0, top, 100, 20);

  it("follows rows and headings by the group they are in", () => {
    document.body.innerHTML = `<div data-leg="g"><h2 class="group-heading"></h2><p data-task-id="t"></p></div>`;
    expect([...Slides.movable(document.body).keys()]).toStrictEqual([
      " g",
      "t g",
    ]);
    expect(Slides.movable(null).size).toBe(0);
    document.body.innerHTML = '<p data-task-id="t"></p>'.repeat(301);
    expect(Slides.movable(document.body).size).toBe(0);
  });

  it("knows a task that went to another group, unless it was in several", () => {
    const element = document.createElement("p");
    const now = new Map([["t b", element]]);
    expect(Slides.placeBefore("t b", new Map([["t b", box(1)]]), now)?.y).toBe(
      1,
    );
    expect(Slides.placeBefore("t b", new Map([["t a", box(2)]]), now)?.y).toBe(
      2,
    );
    expect(
      Slides.placeBefore(" b", new Map([[" a", box(3)]]), now),
    ).toBeUndefined();
    const both = new Map([
      ["t a", box(1)],
      ["t c", box(2)],
    ]);
    expect(Slides.placeBefore("t b", both, now)).toBeUndefined();
  });

  it.each([
    ["slides a row from where it was", box(40), 0, "translate(0px, 40px)"],
    ["lets a new row appear", undefined, 0, "appears"],
    ["leaves a row that stays", box(0), 0, "still"],
    ["leaves a row out of sight", box(5000), 6000, "still"],
    ["leaves a new row out of sight", undefined, 6000, "still"],
  ])("%s", (_what, before, top, seen) => {
    const element = document.createElement("p");
    ReactEvents.place(element, top);
    const animate = vi.fn<(frames: { transform?: string }[]) => void>();
    Object.defineProperty(element, "animate", { value: animate });
    Slides.animate(element, before);
    const [call] = animate.mock.calls;
    expect(
      call === undefined ? "still" : (call[0][0]?.transform ?? "appears"),
    ).toBe(seen);
  });

  it("takes as long as the speed of animations says", () => {
    const element = document.createElement("p");
    ReactEvents.place(element, 0);
    const animate = vi.fn<Element["animate"]>();
    Object.defineProperty(element, "animate", { value: animate });
    Motion.show("fast");
    Slides.animate(element, box(40));
    Motion.show("on");
    Slides.animate(element, box(40));
    expect(animate.mock.calls).toMatchObject([
      [expect.anything(), { duration: 90 }],
      [expect.anything(), { duration: 180 }],
    ]);
  });
});
