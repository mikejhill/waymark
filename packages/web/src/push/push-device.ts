/** @file Push notifications on this device: ask the browser, and tell the server. */

import type { PushRegistration, Transport } from "../sync/index.js";

/**
 * Where this device stands. `unsupported` covers browsers without push and pages not served
 * over HTTPS; `blocked` means the user refused in the browser.
 */
export type PushState = "unsupported" | "blocked" | "off" | "on";

/** Decode the server's URL-safe base64 key. */
function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(base64), (char) => char.codePointAt(0) ?? 0);
}

/** The fields the server needs from a browser subscription. */
function registrationOf(subscription: PushSubscription): PushRegistration {
  const { endpoint, keys } = subscription.toJSON();
  return {
    endpoint: endpoint ?? "",
    p256dh: keys?.["p256dh"] ?? "",
    auth: keys?.["auth"] ?? "",
  };
}

/** Turns push notifications on and off for this browser. */
export class PushDevice {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /** The service worker, or null where push cannot work. */
  async #worker(): Promise<ServiceWorkerRegistration | null> {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      return null;
    }
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  }

  /** Where this device stands now. */
  async state(): Promise<PushState> {
    const worker = await this.#worker();
    if (worker === null) {
      return "unsupported";
    }
    if (Notification.permission === "denied") {
      return "blocked";
    }
    const subscription = await worker.pushManager.getSubscription();
    return subscription === null ? "off" : "on";
  }

  /** Ask for permission and register this device. Call from a button press. */
  async turnOn(): Promise<PushState> {
    const worker = await this.#worker();
    if (worker === null) {
      return "unsupported";
    }
    if ((await Notification.requestPermission()) !== "granted") {
      return this.state();
    }
    const subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(await this.#transport.pushKey()),
    });
    try {
      await this.#transport.pushSubscribe(registrationOf(subscription));
    } catch (error: unknown) {
      // Without the server's record nothing would arrive, so do not look turned on.
      await subscription.unsubscribe();
      throw error;
    }
    return "on";
  }

  /** Stop notifications on this device; does nothing when they are off. */
  async turnOff(): Promise<PushState> {
    const worker = await this.#worker();
    const subscription = await worker?.pushManager.getSubscription();
    if (subscription !== null && subscription !== undefined) {
      await subscription.unsubscribe();
      await this.#transport.pushUnsubscribe(subscription.endpoint);
    }
    return this.state();
  }

  /** Send a test notification to every device of the account. */
  test(): Promise<void> {
    return this.#transport.pushTest();
  }
}
