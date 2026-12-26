/** @file Sends pushes through the browser makers' push services, encrypted end to end. */

import { Agent } from "node:https";

import { generateVAPIDKeys, sendNotification } from "web-push";

import { PublicAddresses } from "../shared/public-address.ts";
import type {
  PushSender,
  PushSubscription,
  SendOutcome,
  VapidKeys,
} from "./push-service.ts";

/** The real sender. */
export class WebPushSender implements PushSender {
  /** A reminder is of no use hours late, so push services may drop it after this. */
  static readonly #ttlSeconds = 4 * 60 * 60;
  static readonly #timeoutMs = 10_000;
  /** Any name can be registered as a push service, so it may not lead into the server's network. */
  static readonly #publicOnly = new Agent({
    lookup: (hostname, options, callback) => {
      PublicAddresses.lookup(hostname, options, callback);
    },
  });

  readonly #contact: string;

  /**
   * Create the sender.
   * @param contact - An https address push services can use to learn who runs this server.
   */
  constructor(contact: string) {
    this.#contact = contact;
  }

  /** Make a new key pair. */
  generateKeys(): VapidKeys {
    return generateVAPIDKeys();
  }

  /** Encrypt and send a message to one device. */
  async send(
    subscription: PushSubscription,
    message: string,
    keys: VapidKeys,
  ): Promise<SendOutcome> {
    const { endpoint, p256dh, auth } = subscription;
    try {
      if (PublicAddresses.isNamedPrivate(new URL(endpoint))) {
        throw PublicAddresses.outOfBounds();
      }
      await sendNotification({ endpoint, keys: { p256dh, auth } }, message, {
        TTL: WebPushSender.#ttlSeconds,
        timeout: WebPushSender.#timeoutMs,
        agent: WebPushSender.#publicOnly,
        urgency: "high",
        contentEncoding: "aes128gcm",
        vapidDetails: { subject: this.#contact, ...keys },
      });
      return "sent";
    } catch (error: unknown) {
      const status = WebPushSender.#statusOf(error);
      if (status === 404 || status === 410) {
        return "gone";
      }
      throw new Error(
        status === null
          ? "The push service could not be reached"
          : `The push service answered ${String(status)}`,
        { cause: error },
      );
    }
  }

  /** The HTTP status a push service answered with, or null when it did not answer. */
  static #statusOf(error: unknown): number | null {
    return typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
      ? error.statusCode
      : null;
  }
}
