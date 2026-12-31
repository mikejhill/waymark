/** @file Tests for the words between the page and the Android app around it. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { PhoneApp } from "../src/shared/phone-app.ts";

/** The app's end of the line. */
class FakeLine {
  readonly heard: string[] = [];
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;

  /** Hear from the page. */
  postMessage(text: string): void {
    this.heard.push(text);
  }
}

describe("PhoneApp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is not around a page in a browser, which can talk to it all the same", () => {
    vi.stubGlobal("window", {});
    expect(PhoneApp.isAround).toBe(false);
    PhoneApp.tell("closed");
    PhoneApp.listen(vi.fn())();
    vi.stubGlobal("window", undefined);
    expect(PhoneApp.isAround).toBe(false);
  });

  it("has the page open the task of a notification", () => {
    const line = new FakeLine();
    vi.stubGlobal("window", { waymarkApp: line });
    expect(PhoneApp.isAround).toBe(true);
    const open = vi.fn();
    const stop = PhoneApp.listen(open);
    expect(line.heard).toStrictEqual(["ready"]);
    line.onmessage?.({ data: '{"openTask":"t1"}' });
    line.onmessage?.({ data: "anything else" });
    expect(open.mock.calls).toStrictEqual([["t1"]]);
    stop();
    expect(line.onmessage).toBeNull();
  });
});
