/** @file Tests for turning notifications on and off on a device. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PushDevice } from "../../src/push/index.ts";
import type { PushApi, PushRegistration } from "../../src/sync/index.ts";

/** A server that keeps which devices it sends to. */
class PushServer implements PushApi {
  readonly devices = new Set<string>();
  /** Set to refuse every subscription. */
  isDown = false;
  tests = 0;

  /** Two bytes whose text differs between the kinds of base64. */
  async pushKey(): Promise<string> {
    return Promise.resolve("_-8");
  }

  /** Send to a device. */
  async pushSubscribe({ endpoint }: PushRegistration): Promise<void> {
    if (this.isDown) {
      return Promise.reject(new Error("down"));
    }
    this.devices.add(endpoint);
    return Promise.resolve();
  }

  /** Go on sending to a device it knows. */
  async pushRenew({ endpoint }: PushRegistration): Promise<boolean> {
    return Promise.resolve(this.devices.has(endpoint));
  }

  /** Send no more. */
  async pushUnsubscribe(endpoint: string): Promise<void> {
    this.devices.delete(endpoint);
    return Promise.resolve();
  }

  /** Send a test. */
  async pushTest(): Promise<void> {
    this.tests++;
    return Promise.resolve();
  }

  /** Not used here. */
  async mailConfigured(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** Not used here. */
  async mailTest(): Promise<void> {
    return Promise.resolve();
  }
}

/** A browser's side of push. */
class PushBrowser {
  static readonly endpoint = "https://push.test/1";

  isOn = false;
  permission: NotificationPermission = "default";
  /** What the user says when asked. */
  reply: NotificationPermission = "granted";
  key: Uint8Array | null = null;
  /** What the subscription says of itself. */
  json: PushSubscriptionJSON = {
    endpoint: PushBrowser.endpoint,
    keys: { p256dh: "p", auth: "a" },
  };

  /** Take the place of the browser's own. */
  install(): void {
    const subscription = {
      endpoint: PushBrowser.endpoint,
      toJSON: () => this.json,
      unsubscribe: async () => {
        this.isOn = false;
        return Promise.resolve(true);
      },
    };
    const pushManager = {
      getSubscription: async () =>
        Promise.resolve(this.isOn ? subscription : null),
      subscribe: async (options: { applicationServerKey: Uint8Array }) => {
        this.key = options.applicationServerKey;
        this.isOn = true;
        return Promise.resolve(subscription);
      },
    };
    const permission = (): NotificationPermission => this.permission;
    vi.stubGlobal("PushManager", {});
    vi.stubGlobal("Notification", {
      get permission() {
        return permission();
      },
      requestPermission: async () => {
        this.permission = this.reply;
        return Promise.resolve(this.reply);
      },
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => Promise.resolve({ pushManager }),
      },
    });
  }
}

describe("PushDevice", () => {
  let server: PushServer;
  let browser: PushBrowser;
  let device: PushDevice;

  beforeEach(() => {
    localStorage.clear();
    server = new PushServer();
    browser = new PushBrowser();
    browser.install();
    device = new PushDevice(server, "ann");
  });

  it("turns on with the server's key, and off again", async () => {
    expect(await PushDevice.state()).toBe("off");
    expect(await device.turnOn()).toBe("on");
    expect(browser.key).toStrictEqual(Uint8Array.from([255, 239]));
    expect(await PushDevice.state()).toBe("on");
    expect([...server.devices]).toStrictEqual([PushBrowser.endpoint]);
    expect(await device.turnOff()).toBe("off");
    expect(server.devices.size).toBe(0);
    expect(await device.turnOff()).toBe("off");
  });

  it("is blocked when the user refuses", async () => {
    browser.reply = "denied";
    expect(await device.turnOn()).toBe("blocked");
    expect(browser.isOn).toBe(false);
  });

  it("stays off when the server does not take the device", async () => {
    server.isDown = true;
    await expect(device.turnOn()).rejects.toThrow("down");
    expect(await PushDevice.state()).toBe("off");
  });

  it("is unsupported without a service worker", async () => {
    vi.stubGlobal("navigator", {});
    expect(await PushDevice.state()).toBe("unsupported");
    expect(await device.turnOn()).toBe("unsupported");
    expect(await device.turnOff()).toBe("unsupported");
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration: async () => Promise.resolve() },
    });
    expect(await PushDevice.state()).toBe("unsupported");
  });

  it("goes on for the same person after being signed out elsewhere", async () => {
    await device.turnOn();
    server.devices.clear();
    await device.renew();
    expect(server.devices.size).toBe(1);
  });

  it("is turned off for someone else who signs in here", async () => {
    await device.turnOn();
    server.devices.clear();
    await new PushDevice(server, "ben").renew();
    expect(await PushDevice.state()).toBe("off");
  });

  it("stays on for whom the server knows it is, where the browser remembers nothing", async () => {
    const storage = vi.spyOn(Storage.prototype, "getItem");
    storage.mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await device.turnOn();
    await device.renew();
    expect(await PushDevice.state()).toBe("on");
  });

  it("does nothing after opening while it is off", async () => {
    await device.renew();
    expect(server.devices.size).toBe(0);
  });

  it("gives the server something even for a subscription without keys", async () => {
    const subscribe = vi.spyOn(server, "pushSubscribe");
    browser.json = {};
    await device.turnOn();
    expect(subscribe).toHaveBeenCalledWith({
      endpoint: "",
      p256dh: "",
      auth: "",
    });
  });

  it("asks the server for a test", async () => {
    await device.test();
    expect(server.tests).toBe(1);
  });
});
