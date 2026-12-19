/** @file Sends pushes through the browser makers' push services, encrypted end to end. */

import { Agent } from "node:https";

import { generateVAPIDKeys, sendNotification } from "web-push";

import {
  namesPrivateAddress,
  outOfBounds,
  publicLookup,
} from "../shared/public-address.js";
import type {
  PushSender,
  PushSubscription,
  SendOutcome,
  VapidKeys,
} from "./push-service.js";

/** A reminder is of no use hours late, so push services may drop it after this. */
const TTL_SECONDS = 4 * 60 * 60;

const TIMEOUT_MS = 10_000;

/** Any name can be registered as a push service, so it may not lead into the server's network. */
const PUBLIC_ONLY = new Agent({ lookup: publicLookup });

/** The HTTP status a push service answered with, or null when it did not answer. */
function statusOf(error: unknown): number | null {
  return typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
    ? error.statusCode
    : null;
}

/** The real sender. */
export class WebPushSender implements PushSender {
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
      if (namesPrivateAddress(new URL(endpoint))) {
        throw outOfBounds();
      }
      await sendNotification({ endpoint, keys: { p256dh, auth } }, message, {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the library names it after the HTTP header
        TTL: TTL_SECONDS,
        timeout: TIMEOUT_MS,
        agent: PUBLIC_ONLY,
        urgency: "high",
        contentEncoding: "aes128gcm",
        vapidDetails: { subject: this.#contact, ...keys },
      });
      return "sent";
    } catch (error: unknown) {
      const status = statusOf(error);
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
}
