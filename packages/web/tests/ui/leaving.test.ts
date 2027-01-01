/** @file Tests for how long completed tasks stay in a list. */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Departures } from "../../src/ui/departures.ts";
import { useLeaving } from "../../src/ui/Leaving.tsx";
import { Motion } from "../../src/ui/motion.ts";
import { EntityActions, TaskActions } from "../../src/workspace/index.ts";
import { Screen } from "./screen.ts";

/** A list with one task, which is completed again and again. */
class List {
  readonly #ws = Screen.inbox(["Sweep the step"]).ws;
  readonly #root = createRoot(document.createElement("div"));
  #shown: ReturnType<typeof useLeaving> | undefined;

  constructor() {
    const Shown = (): null => {
      this.#shown = useLeaving();
      return null;
    };
    act(() => {
      this.#root.render(createElement(Shown));
    });
  }

  /** How many tasks are on their way out. */
  get leaving(): number {
    return this.#shown?.leaving.size ?? 0;
  }

  /** Complete the task. */
  complete(): void {
    const { state } = this.#ws;
    const commands = new TaskActions(this.#ws.context()).toggleComplete(
      this.#ws.task("Sweep the step"),
    );
    act(() => {
      this.#shown?.leave(commands, state, state);
    });
  }

  /** Take completing it back. */
  undo(): void {
    act(() => {
      this.#shown?.stop();
    });
  }

  /** Let time pass. */
  static wait(ms: number): void {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  /** Take the list away. */
  close(): void {
    act(() => {
      this.#root.unmount();
    });
  }
}

describe("useLeaving", () => {
  let list: List;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    list = new List();
  });

  afterEach(() => {
    list.close();
    Motion.show("on");
    vi.useRealTimers();
  });

  it.each([
    ["slow", 449],
    ["on", 299],
    ["fastest", 74],
  ] as const)("keeps a task as long as the speed %s says", (pace, last) => {
    Motion.show(pace);
    list.complete();
    List.wait(last);
    expect(list.leaving).toBe(1);
    List.wait(1);
    expect(list.leaving).toBe(0);
  });

  it("keeps nothing when animations are off", () => {
    Motion.show("off");
    list.complete();
    expect(list.leaving).toBe(0);
  });

  it("keeps a task its whole time when it is completed again after undo", () => {
    list.complete();
    List.wait(200);
    list.undo();
    expect(list.leaving).toBe(0);
    list.complete();
    List.wait(299);
    expect(list.leaving).toBe(1);
  });
});

describe("Departures", () => {
  it("names the tasks a change put in the Trash", () => {
    const screen = Screen.inbox(["One", "Two"]);
    const before = screen.ws.state;
    expect(Departures.deleted(before, before)).toStrictEqual([]);
    screen.ws.run(
      new EntityActions(screen.ws.context()).trash(
        "task",
        screen.ws.task("One").id,
      ),
    );
    expect(
      Departures.deleted(before, screen.ws.state).map(({ title }) => title),
    ).toStrictEqual(["One"]);
  });
});
