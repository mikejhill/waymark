/** @file Posts webhook messages over HTTP, and keeps people who do not run the server out of its network. */

import { lookup, type LookupAddress } from "node:dns";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

import type { WebhookMessage, WebhookSender } from "./webhook-service.js";

const TIMEOUT_MS = 10_000;

/** Addresses that are not on the public internet: private, local, shared, reserved, and multicast. */
const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  PRIVATE.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 127],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  PRIVATE.addSubnet(network, prefix, "ipv6");
}

/** True when an IP address is not on the public internet. */
export function isPrivateAddress(address: string): boolean {
  return PRIVATE.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

/** The message for an address that is out of bounds. */
function outOfBounds(): Error {
  return new Error(
    "Only the server's owner can use an address on the server's own network",
  );
}

/**
 * Look a name up, refusing private addresses. Checking here, where the connection is made,
 * leaves no moment in which the name could start to mean something else.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(
    hostname,
    { ...options, all: true },
    (error: Error | null, addresses: LookupAddress[]) => {
      const [first] = addresses;
      if (error !== null || first === undefined) {
        callback(error ?? new Error("No such address"), "", 0);
      } else if (addresses.some(({ address }) => isPrivateAddress(address))) {
        callback(outOfBounds(), "", 0);
      } else if (options.all === true) {
        callback(null, addresses);
      } else {
        callback(null, first.address, first.family);
      }
    },
  );
};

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
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (!local && isIP(host) !== 0 && isPrivateAddress(host)) {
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
