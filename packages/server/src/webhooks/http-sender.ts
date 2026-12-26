/** @file Posts webhook messages over HTTP, and keeps people who do not run the server out of its network. */

import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";

import { PublicAddresses } from "../shared/public-address.ts";
import type { WebhookMessage, WebhookSender } from "./webhook-sender.ts";

/** The real sender. It does not follow redirects. */
export class HttpWebhookSender implements WebhookSender {
  static readonly #timeoutMs = 10_000;
  /** What failed connections mean, in words. */
  static readonly #problems: ReadonlyMap<string | undefined, string> = new Map([
    ["ENOTFOUND", "The address could not be found"],
    ["EAI_AGAIN", "The address could not be found"],
    ["ECONNREFUSED", "Nothing answered at the address"],
  ]);

  /** Post a message; returns the HTTP status. */
  send({ url, headers, body, local }: WebhookMessage): Promise<number> {
    const target = new URL(url);
    if (!local && PublicAddresses.isNamedPrivate(target)) {
      return Promise.reject(PublicAddresses.outOfBounds());
    }
    const request = target.protocol === "https:" ? requestHttps : requestHttp;
    return new Promise((resolve, reject) => {
      const outgoing = request(
        target,
        {
          method: "POST",
          headers: { ...headers, "content-length": Buffer.byteLength(body) },
          signal: AbortSignal.timeout(HttpWebhookSender.#timeoutMs),
          ...(local
            ? {}
            : {
                lookup: (hostname, options, callback) => {
                  PublicAddresses.lookup(hostname, options, callback);
                },
              }),
        },
        (response) => {
          // Only the status matters, so do not read what may be a long answer.
          response.destroy();
          resolve(response.statusCode ?? 0);
        },
      );
      outgoing.on("error", (error) => {
        reject(HttpWebhookSender.#problemOf(error));
      });
      outgoing.end(body);
    });
  }

  /** A failed connection in words, where there are better ones than the system's. */
  static #problemOf(error: NodeJS.ErrnoException): Error {
    const known =
      error.name === "TimeoutError" || error.name === "AbortError"
        ? "The address took too long to answer"
        : HttpWebhookSender.#problems.get(error.code);
    return known === undefined ? error : new Error(known, { cause: error });
  }
}
