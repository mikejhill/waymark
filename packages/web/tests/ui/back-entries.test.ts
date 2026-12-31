/** @file Tests for Back closing what is open over the page. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { BackEntries } from "../../src/ui/back-entries.ts";

/** The browser, going through its history. */
class Travel {
  /** Wait until the browser has gone where the history says. */
  static async gone(): Promise<void> {
    await new Promise<void>((resolve) => {
      window.addEventListener(
        "popstate",
        () => {
          resolve();
        },
        { once: true },
      );
    });
  }
}

describe("BackEntries", () => {
  beforeEach(() => {
    window.history.pushState({ page: 1 }, "", "#/today");
  });

  it("closes what is open on Back, and goes no further", async () => {
    const close = vi.fn<() => void>();
    BackEntries.add(close);
    // What the page itself keeps on its entry is still there.
    expect(window.history.state).toMatchObject({ page: 1 });
    const back = Travel.gone();
    window.history.back();
    await back;
    expect(BackEntries.pop()).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe("#/today");
    expect(BackEntries.pop()).toBe(false);
  });

  it("takes its entry away when it is closed another way", async () => {
    const close = vi.fn<() => void>();
    const closed = BackEntries.add(close);
    const back = Travel.gone();
    closed();
    await back;
    expect(window.history.state).toStrictEqual({ page: 1 });
    expect(BackEntries.pop()).toBe(true);
    expect(BackEntries.pop()).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it("passes over the entry of something long closed", async () => {
    BackEntries.add(vi.fn<() => void>());
    const back = Travel.gone();
    window.history.back();
    await back;
    BackEntries.pop();
    const forward = Travel.gone();
    window.history.forward();
    await forward;
    const away = Travel.gone();
    expect(BackEntries.pop()).toBe(true);
    await away;
    expect(BackEntries.pop()).toBe(true);
    expect(window.history.state).toStrictEqual({ page: 1 });
  });

  it("waits with a new entry while the browser is on its way back", async () => {
    const closed = BackEntries.add(vi.fn<() => void>());
    closed();
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
    const back = Travel.gone();
    const close = vi.fn<() => void>();
    BackEntries.add(close);
    await back;
    expect(BackEntries.pop()).toBe(true);
    expect(close).not.toHaveBeenCalled();
    const again = Travel.gone();
    window.history.back();
    await again;
    expect(BackEntries.pop()).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it("gives its entry to the page that is gone to from it", () => {
    expect(BackEntries.leaveFor("#/inbox")).toBe(false);
    const closed = BackEntries.add(vi.fn<() => void>());
    const { length } = window.history;
    expect(BackEntries.leaveFor("#/inbox")).toBe(true);
    expect(window.location.hash).toBe("#/inbox");
    expect(window.history).toHaveLength(length);
    closed();
    expect(BackEntries.leaveFor("#/today")).toBe(false);
  });
});
