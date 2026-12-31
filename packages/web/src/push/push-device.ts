/** @file Push notifications on this device: ask the browser, and tell the server. */

import { AppAddress } from "../shared/app-address.ts";
import type { PushApi, PushRegistration } from "../sync/index.ts";

/**
 * Where this device stands. `unsupported` covers browsers without push and pages not served
 * over HTTPS; `blocked` means the user refused in the browser.
 */
export type PushState = "unsupported" | "blocked" | "off" | "on";

/** Turns push notifications on and off for this browser. */
export class PushDevice {
  /** Where this browser remembers for whom notifications are on. */
  static readonly #owner = "waymark.push";

  readonly #api: PushApi;
  readonly #userId: string;

  /** For whoever is signed in. */
  constructor(api: PushApi, userId: string) {
    this.#api = api;
    this.#userId = userId;
  }

  /** The service worker, or null where push cannot work. */
  static async #worker(): Promise<ServiceWorkerRegistration | null> {
    if (
      // The worker found there is Home Assistant's, with its own notifications.
      AppAddress.inHomeAssistant ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      return null;
    }
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  }

  /** Where this device stands now. */
  static async state(): Promise<PushState> {
    const worker = await PushDevice.#worker();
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
    const worker = await PushDevice.#worker();
    if (worker === null) {
      return "unsupported";
    }
    if ((await Notification.requestPermission()) !== "granted") {
      return PushDevice.state();
    }
    const subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: PushDevice.#keyBytes(await this.#api.pushKey()),
    });
    try {
      await this.#api.pushSubscribe(PushDevice.#registrationOf(subscription));
    } catch (error: unknown) {
      // Without the server's record nothing would arrive, so do not look turned on.
      await subscription.unsubscribe();
      throw error;
    }
    PushDevice.#rememberOwner(this.#userId);
    return "on";
  }

  /** Stop notifications on this device; does nothing when they are off. */
  async turnOff(): Promise<PushState> {
    const worker = await PushDevice.#worker();
    const subscription = await worker?.pushManager.getSubscription();
    if (subscription !== null && subscription !== undefined) {
      await subscription.unsubscribe();
      await this.#api.pushUnsubscribe(subscription.endpoint);
    }
    return PushDevice.state();
  }

  /**
   * After opening: let what is on already go on with this session. Being signed out from
   * elsewhere ended it on the server. What someone else turned on here is not for this account,
   * so then it is turned off.
   */
  async renew(): Promise<void> {
    const worker = await PushDevice.#worker();
    const subscription = await worker?.pushManager.getSubscription();
    if (subscription === null || subscription === undefined) {
      return;
    }
    const registration = PushDevice.#registrationOf(subscription);
    if (PushDevice.#rememberedOwner() === this.#userId) {
      await this.#api.pushSubscribe(registration);
    } else if (await this.#api.pushRenew(registration)) {
      // Turned on before this was remembered, and the server knows for whom.
      PushDevice.#rememberOwner(this.#userId);
    } else {
      await subscription.unsubscribe();
    }
  }

  /** Send a test notification to every device of the account. */
  test(): Promise<void> {
    return this.#api.pushTest();
  }

  /** Decode the server's URL-safe base64 key. */
  static #keyBytes(key: string): Uint8Array<ArrayBuffer> {
    const base64 = key.replaceAll("-", "+").replaceAll("_", "/");
    return Uint8Array.from(atob(base64), (char) => char.codePointAt(0) ?? 0);
  }

  /** The fields the server needs from a browser subscription. */
  static #registrationOf(subscription: PushSubscription): PushRegistration {
    const { endpoint, keys } = subscription.toJSON();
    return {
      endpoint: endpoint ?? "",
      p256dh: keys?.["p256dh"] ?? "",
      auth: keys?.["auth"] ?? "",
    };
  }

  /** For whom notifications were turned on here, or null when that is not known. */
  static #rememberedOwner(): string | null {
    try {
      return localStorage.getItem(PushDevice.#owner);
    } catch {
      return null;
    }
  }

  /** Remember for whom notifications are on. */
  static #rememberOwner(userId: string): void {
    try {
      localStorage.setItem(PushDevice.#owner, userId);
    } catch {
      // The browser keeps nothing; then the server says for whom they are.
    }
  }
}
