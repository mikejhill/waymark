/** @file Tests for what the page hands to the phone app around it, or to the browser. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { PhoneApp } from "../../src/shared/phone-app.ts";
import { Downloads } from "../../src/ui/downloads.ts";
import { DeviceLook } from "../../src/ui/Theme.tsx";

/** The phone app around the page. */
class FakeApp {
  /** Put it there, and hear what it is told. */
  static around(): unknown[] {
    const heard: unknown[] = [];
    vi.stubGlobal("waymarkApp", {
      postMessage: (text: string) => heard.push(JSON.parse(text)),
      onmessage: null,
    });
    return heard;
  }
}

describe("Downloads", () => {
  it("gives a file to the browser under a safe name", () => {
    const made = vi.fn(() => "blob:1");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() }),
    );
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    Downloads.text("Home/Garden.csv", "text/csv", "a");
    Downloads.text("///", "text/csv", "a");
    expect(names).toStrictEqual(["Home Garden.csv", "list"]);
    expect(made).toHaveBeenCalledTimes(2);
  });

  it("gives it to the phone app instead, which has no downloads of a browser", () => {
    const heard = FakeApp.around();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    Downloads.text("Home/Garden.csv", "text/csv", "a,b");
    expect(heard).toStrictEqual([
      { file: { name: "Home Garden.csv", type: "text/csv", text: "a,b" } },
    ]);
    expect(click).not.toHaveBeenCalled();
  });
});

describe("the background around the page", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("style");
  });

  it("is told to the phone app with every look", () => {
    const heard = FakeApp.around();
    document.documentElement.style.backgroundColor = "rgb(19, 22, 20)";
    DeviceLook.show(DeviceLook.read());
    expect(heard).toStrictEqual([{ background: "rgb(19, 22, 20)" }]);
  });

  it("is nobody's to know in a browser", () => {
    expect(PhoneApp.isAround).toBe(false);
    expect(() => {
      PhoneApp.paint();
    }).not.toThrow();
  });
});
