/** @file Tests for Waymark as a page of its own at Home Assistant's address. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FullPage } from "../src/shared/full-page.ts";
import { HomeAssistantSignIn } from "../src/shared/home-assistant-sign-in.ts";

/** A browser tab with Waymark in it. */
class Tab {
  readonly kept = new Map<string, string>();
  readonly went: string[] = [];
  reloads = 0;
  readonly cookies = new Map([["ingress_session", "before"]]);
  readonly #listeners = new Map<string, () => void>();

  /** Someone signs in to Home Assistant, or out of it. */
  signIn(refresh: string | null): void {
    this.kept.set(
      "hassTokens",
      JSON.stringify({
        ["refresh_token"]: refresh,
        clientId: "c",
        hassUrl: "https://ha.test",
      }),
    );
  }

  /** Have the page hear of something. */
  hear(type: string): void {
    this.#listeners.get(type)?.();
  }

  /** Have Waymark be at a path, inside another page or not. */
  show(pathname: string, around: string | null, userAgent = "Firefox"): void {
    const { cookies } = this;
    const location = (path: string): object => ({
      pathname: path,
      href: `https://ha.test${path}`,
      origin: "https://ha.test",
      reload: () => {
        this.reloads++;
      },
      replace: (to: string) => {
        this.went.push(to);
      },
    });
    const addEventListener = (type: string, heard: () => void): void => {
      this.#listeners.set(type, heard);
    };
    const page: Record<string, unknown> = {
      location: location(pathname),
      addEventListener,
    };
    page["parent"] = around === null ? page : { location: location(around) };
    vi.stubGlobal("window", page);
    vi.stubGlobal("document", {
      addEventListener,
      get cookie() {
        return [...cookies].map((each) => each.join("=")).join("; ");
      },
      set cookie(text: string) {
        const [, name = "", value = ""] = /^(\w+)=(\w*)/.exec(text) ?? [];
        if (text.includes("max-age=0")) {
          cookies.delete(name);
        } else {
          cookies.set(name, value);
        }
      },
    });
    vi.stubGlobal("navigator", { userAgent });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => this.kept.get(key) ?? null,
      setItem: (key: string, value: string) => this.kept.set(key, value),
    });
  }
}

describe("FullPage", () => {
  const INGRESS = "/api/hassio_ingress/a-B_9/";
  let tab: Tab;

  beforeEach(() => {
    tab = new Tab();
    tab.signIn("first-sign-in");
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

  it("is not offered where Home Assistant keeps no sign-in, nor in a browser that keeps nothing", () => {
    tab.show(INGRESS, "/app/1a2b_waymark");
    tab.signIn(null);
    expect(FullPage.other).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    expect(FullPage.other).toBeNull();
    expect(FullPage.resume()).toBe(false);
  });

  it("goes to Home Assistant when nobody is signed in to it", () => {
    tab.show(INGRESS, null);
    tab.cookies.set("waymark_full_page", "1a2b_waymark");
    tab.signIn(null);
    expect(FullPage.begin()).toBe(false);
    expect(tab.went).toStrictEqual(["/app/1a2b_waymark"]);
  });

  it("goes on with a session made for whoever is signed in, and replaces any other", async () => {
    const renew = vi.fn(async () => {
      const signIn = HomeAssistantSignIn.read();
      if (signIn !== null) {
        HomeAssistantSignIn.noteSession(signIn);
      }
      return Promise.resolve(true);
    });
    tab.show(INGRESS, null);
    await FullPage.claim(renew);
    await FullPage.claim(renew);
    expect(renew).toHaveBeenCalledOnce();
    tab.signIn("second-sign-in");
    await FullPage.claim(renew);
    expect(renew).toHaveBeenCalledTimes(2);
    // Home Assistant's own page gets another one, and does not say for whom.
    tab.show(INGRESS, "/app/1a2b_waymark");
    FullPage.resume();
    tab.show(INGRESS, null);
    await FullPage.claim(renew);
    expect(renew).toHaveBeenCalledTimes(3);
    expect(tab.cookies.has("ingress_session")).toBe(true);
  });

  it.each([null, async () => Promise.resolve(false)])(
    "drops a session of nobody knows whom when it gets no other",
    async (renew) => {
      tab.show(INGRESS, null);
      await FullPage.claim(renew);
      expect(tab.cookies.has("ingress_session")).toBe(false);
    },
  );

  it("still knows the app after a sign-out, which empties the storage", () => {
    tab.show(INGRESS, "/app/1a2b_waymark");
    FullPage.toggle();
    tab.kept.clear();
    expect(FullPage.app).toBe("1a2b_waymark");
  });

  it.each(["storage", "focus", "visibilitychange"])(
    "starts anew once it hears, by %s, that someone signed out of Home Assistant",
    (type) => {
      tab.show(INGRESS, null);
      expect(FullPage.begin()).toBe(true);
      tab.hear(type);
      expect(tab.reloads).toBe(0);
      tab.signIn(null);
      tab.hear(type);
      expect(tab.reloads).toBe(1);
    },
  );

  it("takes a sign-in that Home Assistant ended for none", () => {
    tab.show(INGRESS, null);
    const signIn = HomeAssistantSignIn.read();
    expect(signIn).not.toBeNull();
    HomeAssistantSignIn.noteRefused(
      signIn ?? { refreshToken: "", clientId: "", mark: "" },
    );
    expect(HomeAssistantSignIn.read()).toBeNull();
    tab.signIn("second-sign-in");
    expect(HomeAssistantSignIn.read()?.refreshToken).toBe("second-sign-in");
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
    tab.cookies.set("waymark_full_page", "1a2b_waymark");
    expect(FullPage.other).toBeNull();
    expect(FullPage.resume()).toBe(false);
  });
});
