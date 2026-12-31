/** @file Tests for where Waymark is on its host. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { PushDevice } from "../src/push/index.ts";
import { AppAddress } from "../src/shared/app-address.ts";

/** Have the page be at a path. */
class PageAt {
  /** Stand in for the browser's window. */
  static path(pathname: string): void {
    vi.stubGlobal("window", { location: { pathname } });
  }
}

describe("AppAddress", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is the root of the host on a server of its own", () => {
    PageAt.path("/");
    expect(AppAddress.inHomeAssistant).toBe(false);
    expect(AppAddress.of("/api/files/1")).toBe("/api/files/1");
  });

  it("is the path Home Assistant shows Waymark under", () => {
    PageAt.path("/api/hassio_ingress/a-B_9/");
    expect(AppAddress.inHomeAssistant).toBe(true);
    expect(AppAddress.of("/api/files/1")).toBe(
      "/api/hassio_ingress/a-B_9/api/files/1",
    );
  });

  it("leaves Home Assistant's own notifications alone", async () => {
    PageAt.path("/api/hassio_ingress/a-B_9/");
    const getRegistration = vi.fn();
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration } });
    expect(await PushDevice.state()).toBe("unsupported");
    expect(getRegistration).not.toHaveBeenCalled();
  });
});
