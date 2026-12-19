/** @file Posts webhook messages over HTTP, and keeps people who do not run the server out of its network. */

import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";

import {
  namesPrivateAddress,
  outOfBounds,
  publicLookup,
} from "../shared/public-address.js";
import type { WebhookMessage, WebhookSender } from "./webhook-service.js";

const TIMEOUT_MS = 10_000;

/** What failed connections mean, in words. */
const PROBLEMS: ReadonlyMap<string | undefined, string> = new Map([
  ["ENOTFOUND", "The address could not be found"],
  ["EAI_AGAIN", "The address could not be found"],
  ["ECONNREFUSED", "Nothing answered at the address"],
]);

/** A failed connection in words, where there are better ones than the system's. */
function problemOf(error: NodeJS.ErrnoException): Error {
  const known =
    error.name === "TimeoutError" || error.name === "AbortError"
      ? "The address took too long to answer"
      : PROBLEMS.get(error.code);
  return known === undefined ? error : new Error(known, { cause: error });
}

/** The real sender. It does not follow redirects. */
export class HttpWebhookSender implements WebhookSender {
  /** Post a message; returns the HTTP status. */
  send({ url, headers, body, local }: WebhookMessage): Promise<number> {
    const target = new URL(url);
    if (!local && namesPrivateAddress(target)) {
      return Promise.reject(outOfBounds());
    }
    const request = target.protocol === "https:" ? requestHttps : requestHttp;
    return new Promise((resolve, reject) => {
      const outgoing = request(
        target,
        {
          method: "POST",
          headers: { ...headers, "content-length": Buffer.byteLength(body) },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          ...(local ? {} : { lookup: publicLookup }),
        },
        (response) => {
          // Only the status matters, so do not read what may be a long answer.
          response.destroy();
          resolve(response.statusCode ?? 0);
        },
      );
      outgoing.on("error", (error) => {
        reject(problemOf(error));
      });
      outgoing.end(body);
    });
  }
}
