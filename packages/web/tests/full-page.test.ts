/** @file Tests for Waymark as a page of its own at Home Assistant's address. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FullPage } from "../src/shared/full-page.ts";

/** A browser tab with Waymark in it. */
class Tab {
  readonly kept = new Map<string, string>();
  readonly went: string[] = [];

  /** Have Waymark be at a path, inside another page or not. */
  show(pathname: string, around: string | null, userAgent = "Firefox"): void {
    const location = (path: string): object => ({
      pathname: path,
      href: `https://ha.test${path}`,
      replace: (to: string) => {
        this.went.push(to);
      },
    });
    const page: Record<string, unknown> = { location: location(pathname) };
    page["parent"] = around === null ? page : { location: location(around) };
    vi.stubGlobal("window", page);
    vi.stubGlobal("navigator", { userAgent });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => this.kept.get(key) ?? null,
      setItem: (key: string, value: string) => this.kept.set(key, value),
      removeItem: (key: string) => this.kept.delete(key),
    });
  }
}

describe("FullPage", () => {
  const INGRESS = "/api/hassio_ingress/a-B_9/";
  let tab: Tab;

  beforeEach(() => {
    tab = new Tab();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["/1a2b_waymark", "/app/1a2b_waymark", "/app/1a2b_waymark/x"])(
    "leaves the page around it at %s, and does so by itself from then on",
    (around) => {
      tab.show(INGRESS, around);
      expect(FullPage.other).toBe("Open full page");
      expect(FullPage.resume()).toBe(false);
      FullPage.toggle();
      expect(tab.went).toStrictEqual([`https://ha.test${INGRESS}`]);
      expect(FullPage.resume()).toBe(true);
      expect(tab.went).toHaveLength(2);
      expect(FullPage.app).toBe("1a2b_waymark");
    },
  );

  it("goes back into Home Assistant, and stays there", () => {
    tab.show(INGRESS, "/app/1a2b_waymark");
    FullPage.toggle();
    tab.show(INGRESS, null);
    expect(FullPage.resume()).toBe(false);
    expect(FullPage.other).toBe("Show in Home Assistant");
    FullPage.toggle();
    expect(tab.went.at(-1)).toBe("/app/1a2b_waymark");
    tab.show(INGRESS, "/app/1a2b_waymark");
    expect(FullPage.resume()).toBe(false);
  });

  it("finds Home Assistant from an address that was typed in", () => {
    tab.show(INGRESS, null);
    FullPage.toggle();
    expect(tab.went).toStrictEqual(["/"]);
  });

  it.each([
    ["on a server of its own", "/", null, "Firefox"],
    ["in a dashboard", INGRESS, "/lovelace/0", "Firefox"],
    [
      "in Home Assistant's phone app",
      INGRESS,
      "/app/1a2b_waymark",
      "Mozilla/5.0 Home Assistant/2026.12.1 (Android 16)",
    ],
  ])("is not offered %s", (_where, path, around, userAgent) => {
    tab.show(path, around, userAgent);
    tab.kept.set("waymark.fullPage", "1a2b_waymark");
    expect(FullPage.other).toBeNull();
    expect(FullPage.resume()).toBe(false);
  });
});
