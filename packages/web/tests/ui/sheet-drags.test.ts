/** @file Tests for pulling a card down with a finger. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Phone } from "../../src/ui/phone.ts";
import { SheetDrags } from "../../src/ui/sheet-drags.ts";

/** A card with a list and a handle in it, on a phone or not. */
class Pulled {
  readonly close = vi.fn();
  readonly stop: () => void;

  constructor(isNarrow = true) {
    vi.spyOn(window, "matchMedia").mockReturnValue(
      Object.assign(new EventTarget(), {
        matches: isNarrow,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    );
    document.body.innerHTML =
      '<div id="beside"></div><div class="menu-card"><ul id="list"><li id="row"></li></ul><i class="grip" id="grip"></i></div>';
    this.stop = SheetDrags.follow(this.close);
  }

  /** Something a finger does, at a place across and down. */
  static touch(
    type: string,
    on: string,
    ...points: readonly (readonly [number, number])[]
  ): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const touches = points.map(([clientX, clientY], identifier) => ({
      identifier,
      clientX,
      clientY,
    }));
    Object.assign(event, { touches, changedTouches: touches });
    document.getElementById(on)?.dispatchEvent(event);
    return event;
  }

  /** Put a finger down, move it along, and lift it. */
  static pull(
    on: string,
    ...way: readonly (readonly [number, number])[]
  ): void {
    Pulled.touch("touchstart", on, [100, 100]);
    for (const point of way) {
      Pulled.touch("touchmove", on, point);
    }
    Pulled.touch("touchend", on, way.at(-1) ?? [100, 100]);
  }
}

describe("SheetDrags", () => {
  let pulled: Pulled | null = null;

  beforeEach(() => {
    pulled = null;
  });

  afterEach(() => {
    pulled?.stop();
  });

  it("moves the card with the finger, and closes it far enough down", () => {
    pulled = new Pulled();
    const { close } = pulled;
    const card = document.querySelector<HTMLElement>(".menu-card");
    Pulled.touch("touchstart", "row", [100, 100]);
    expect(Pulled.touch("touchmove", "row", [100, 104]).defaultPrevented).toBe(
      false,
    );
    expect(Pulled.touch("touchmove", "row", [100, 150]).defaultPrevented).toBe(
      true,
    );
    expect(card?.style.getPropertyValue("translate")).toMatch(/^0(px)? 50px$/);
    Pulled.touch("touchend", "row", [100, 200]);
    expect(close).toHaveBeenCalledOnce();
    expect(card?.style.getPropertyValue("translate")).toBe("");
  });

  it.each([
    ["it is let go too soon", "row", [[100, 150]]],
    [
      "it goes across",
      "row",
      [
        [160, 110],
        [160, 250],
      ],
    ],
    [
      "it goes up",
      "row",
      [
        [100, 40],
        [100, 250],
      ],
    ],
    ["it is on what is dragged itself", "grip", [[100, 250]]],
    ["it is beside the card", "beside", [[100, 250]]],
  ] as const)("stays when %s", (_why, on, way) => {
    pulled = new Pulled();
    Pulled.pull(on, ...way);
    expect(pulled.close).not.toHaveBeenCalled();
  });

  it("leaves a list that is scrolled down, and two fingers, alone", () => {
    pulled = new Pulled();
    const list = document.getElementById("list");
    Object.assign(list ?? {}, { scrollTop: 20 });
    Pulled.pull("row", [100, 250]);
    Object.assign(list ?? {}, { scrollTop: 0 });
    Pulled.touch("touchstart", "row", [100, 100], [140, 100]);
    Pulled.touch("touchend", "row", [100, 250]);
    expect(pulled.close).not.toHaveBeenCalled();
  });

  it("does nothing on a wide page, or once it has stopped", () => {
    pulled = new Pulled(false);
    Pulled.pull("row", [100, 250]);
    expect(pulled.close).not.toHaveBeenCalled();
    expect(Phone.hasSheet(document.body)).toBe(false);
    pulled = new Pulled();
    pulled.stop();
    Pulled.pull("row", [100, 250]);
    expect(pulled.close).not.toHaveBeenCalled();
    expect(Phone.hasSheet(document.body)).toBe(true);
  });
});
