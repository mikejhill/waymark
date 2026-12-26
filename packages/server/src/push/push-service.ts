/** @file Push notifications: which devices want them, and sending to all of a user's devices. */

import { isIP } from "node:net";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type {
  SessionRecord,
  SqliteStore,
  SubscriptionRecord,
} from "../store/index.ts";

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

/** The session a device signed in with: when it ends, so do its pushes. */
type PushOwner = Pick<SessionRecord, "id" | "userId">;

/** What `PushService` works with. */
export interface PushServiceDependencies {
  readonly store: SqliteStore;
  readonly sender: PushSender;
  readonly clock: Clock;
}

/** Keeps each user's devices and pushes messages to them. */
export class PushService {
  static readonly #keysName = "push.keys";
  /** What a device gets instead of a reminder once its session is over, so that they do not just stop. */
  static readonly #signedOut: PushMessage = {
    title: "Open Waymark to Keep Getting Reminders",
    body: "This device is signed out.",
    taskId: null,
    tag: "signed-out",
  };
  /** The most devices one user can register. */
  static readonly #maxDevices = 20;

  readonly #store: SqliteStore;
  readonly #sender: PushSender;
  readonly #clock: Clock;

  constructor({ store, sender, clock }: PushServiceDependencies) {
    this.#store = store;
    this.#sender = sender;
    this.#clock = clock;
  }

  /** The server's keys, made the first time they are needed. */
  #keys(): VapidKeys {
    const saved = this.#store.instance.get(PushService.#keysName);
    const keys = saved === null ? null : PushService.#decodeKeys(saved);
    if (keys !== null) {
      return keys;
    }
    const created = this.#sender.generateKeys();
    this.#store.instance.set(PushService.#keysName, JSON.stringify(created));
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
  subscribe({ id, userId }: PushOwner, subscription: PushSubscription): void {
    if (!PushService.#isPushEndpoint(subscription.endpoint)) {
      throw new HttpError(400, "badRequest", "Not a push service address");
    }
    const others = this.#store.push
      .of(userId, this.#clock.now().toISOString())
      .filter((known) => known.endpoint !== subscription.endpoint);
    if (others.length >= PushService.#maxDevices) {
      throw new HttpError(
        409,
        "conflict",
        "Too many devices get notifications; turn them off on one first",
      );
    }
    this.#store.push.put(
      userId,
      id,
      subscription,
      this.#clock.now().toISOString(),
    );
  }

  /**
   * Register a browser that has notifications on already, after someone signed in on it.
   * @returns False when they were not turned on for this person, as far as the server knows.
   */
  renew(owner: PushOwner, subscription: PushSubscription): boolean {
    const user = this.#store.push.userOf(subscription.endpoint);
    if (user !== owner.userId) {
      return false;
    }
    this.subscribe(owner, subscription);
    return true;
  }

  /** Forget a user's device. */
  unsubscribe(userId: string, endpoint: string): void {
    this.#store.push.delete(userId, endpoint);
  }

  /**
   * Push a message to every device of a user, forgetting devices that are gone. One whose session
   * is over gets nothing but a last word that says so.
   * @param userId - Whose devices.
   * @param message - What to say.
   * @param devices - Which devices, if not those they have now.
   * @returns The failures, as messages that never include the device's address.
   */
  async send(
    userId: string,
    message: PushMessage,
    devices: readonly SubscriptionRecord[] = this.#store.push.of(
      userId,
      this.#clock.now().toISOString(),
    ),
  ): Promise<string[]> {
    if (devices.length === 0) {
      return [];
    }
    const keys = this.#keys();
    const results = await Promise.allSettled(
      devices.map(async (device) => {
        const { endpoint, p256dh, auth, signedIn } = device;
        const payload = JSON.stringify(
          signedIn ? message : PushService.#signedOut,
        );
        const outcome = await this.#sender.send(
          { endpoint, p256dh, auth },
          payload,
          keys,
        );
        if (outcome === "gone") {
          this.#store.push.deleteStale(device);
        } else if (!signedIn) {
          this.#store.push.silence(device);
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

  /** True for an https address on a public-looking host name, which every push service uses. */
  static #isPushEndpoint(endpoint: string): boolean {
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
  static #decodeKeys(text: string): VapidKeys | null {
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
}
