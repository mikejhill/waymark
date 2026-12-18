/** @file Push notifications: which devices want them, and sending to all of a user's devices. */

import { isIP } from "node:net";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import type { SqliteStore } from "../store/index.js";

/** Where a browser asked for pushes to go, and the keys that encrypt them. */
export interface PushSubscription {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** What a push shows on the device. */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** The task to open when the notification is pressed. */
  readonly taskId: string | null;
  /** A later push with the same tag replaces this one on the device. */
  readonly tag: string;
}

/** The key pair that identifies this server to push services. */
export interface VapidKeys {
  readonly publicKey: string;
  readonly privateKey: string;
}

/** `gone` means the device no longer accepts pushes and should be forgotten. */
export type SendOutcome = "sent" | "gone";

/** Delivers one encrypted message to one device. */
export interface PushSender {
  /** Make a new key pair. */
  generateKeys(): VapidKeys;
  /** Send a message; rejects when the push service cannot be reached or refuses. */
  send(
    subscription: PushSubscription,
    message: string,
    keys: VapidKeys,
  ): Promise<SendOutcome>;
}

const KEYS = "push.keys";

/** The most devices one user can register. */
const MAX_DEVICES = 20;

/** True for an https address on a public-looking host name, which every push service uses. */
function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048 || !URL.canParse(endpoint)) {
    return false;
  }
  const { protocol, hostname, port, username } = new URL(endpoint);
  return (
    protocol === "https:" &&
    port === "" &&
    username === "" &&
    hostname.includes(".") &&
    !hostname.startsWith("[") &&
    isIP(hostname) === 0 &&
    !/\.(local|localhost|internal|lan|home|arpa)\.?$/.test(hostname)
  );
}

/** Decode stored keys. */
function decodeKeys(text: string): VapidKeys | null {
  const value: unknown = JSON.parse(text);
  return typeof value === "object" &&
    value !== null &&
    "publicKey" in value &&
    "privateKey" in value &&
    typeof value.publicKey === "string" &&
    typeof value.privateKey === "string"
    ? { publicKey: value.publicKey, privateKey: value.privateKey }
    : null;
}

/** Keeps each user's devices and pushes messages to them. */
export class PushService {
  readonly #store: SqliteStore;
  readonly #sender: PushSender;
  readonly #clock: Clock;

  constructor(store: SqliteStore, sender: PushSender, clock: Clock) {
    this.#store = store;
    this.#sender = sender;
    this.#clock = clock;
  }

  /** The server's keys, made the first time they are needed. */
  #keys(): VapidKeys {
    const saved = this.#store.instanceValue(KEYS);
    const keys = saved === null ? null : decodeKeys(saved);
    if (keys !== null) {
      return keys;
    }
    const created = this.#sender.generateKeys();
    this.#store.setInstanceValue(KEYS, JSON.stringify(created));
    return created;
  }

  /** The public key a browser needs to subscribe. */
  publicKey(): string {
    return this.#keys().publicKey;
  }

  /**
   * Register a device, or update it if it is already known.
   * @throws HttpError when the address is not a push service or there are too many devices.
   */
  subscribe(userId: string, subscription: PushSubscription): void {
    if (!isPushEndpoint(subscription.endpoint)) {
      throw new HttpError(400, "badRequest", "Not a push service address");
    }
    const others = this.#store
      .pushSubscriptions(userId)
      .filter((known) => known.endpoint !== subscription.endpoint);
    if (others.length >= MAX_DEVICES) {
      throw new HttpError(
        409,
        "conflict",
        "Too many devices get notifications; turn them off on one first",
      );
    }
    this.#store.putPushSubscription(
      userId,
      subscription,
      this.#clock.now().toISOString(),
    );
  }

  /** Forget a user's device. */
  unsubscribe(userId: string, endpoint: string): void {
    this.#store.deletePushSubscription(userId, endpoint);
  }

  /**
   * Push a message to every device of a user, forgetting devices that are gone.
   * @returns The failures, as messages that never include the device's address.
   */
  async send(userId: string, message: PushMessage): Promise<string[]> {
    const devices = this.#store.pushSubscriptions(userId);
    if (devices.length === 0) {
      return [];
    }
    const keys = this.#keys();
    const payload = JSON.stringify(message);
    const results = await Promise.allSettled(
      devices.map(async (device) => {
        const outcome = await this.#sender.send(device, payload, keys);
        if (outcome === "gone") {
          this.unsubscribe(userId, device.endpoint);
        }
      }),
    );
    return results.flatMap((result) =>
      result.status === "rejected"
        ? [
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
          ]
        : [],
    );
  }
}
