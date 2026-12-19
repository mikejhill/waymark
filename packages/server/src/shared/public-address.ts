/** @file Keeps people who do not run the server out of the network it is on. */

import { lookup, type LookupAddress } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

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

/** True when a URL names a private address outright, which is never looked up. */
export function namesPrivateAddress(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return isIP(host) !== 0 && isPrivateAddress(host);
}

/** The message for an address that is out of bounds. */
export function outOfBounds(): Error {
  return new Error(
    "Only the server's owner can use an address on the server's own network",
  );
}

/**
 * Look a name up, refusing private addresses. Checking here, where the connection is made,
 * leaves no moment in which the name could start to mean something else.
 */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(
    hostname,
    { ...options, all: true },
    (error: Error | null, addresses: LookupAddress[] | undefined) => {
      // A failed lookup comes without addresses.
      const [first] = addresses ?? [];
      if (error !== null || addresses === undefined || first === undefined) {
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
