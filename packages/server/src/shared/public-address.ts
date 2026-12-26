/** @file Keeps people who do not run the server out of the network it is on. */

import { lookup, type LookupAddress } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** Keeps requests that users choose away from the server's own network. */
export class PublicAddresses {
  /** Addresses that are not on the public internet: private, local, shared, reserved, and multicast. */
  static readonly #private = PublicAddresses.#blockList([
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
    ["::", 127],
    ["64:ff9b::", 96],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
  ]);

  /** True when an IP address is not on the public internet. */
  static isPrivate(address: string): boolean {
    return PublicAddresses.#private.check(
      address,
      isIP(address) === 6 ? "ipv6" : "ipv4",
    );
  }

  /** True when a URL names a private address outright, which is never looked up. */
  static isNamedPrivate(url: URL): boolean {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return isIP(host) !== 0 && PublicAddresses.isPrivate(host);
  }

  /** The message for an address that is out of bounds. */
  static outOfBounds(): Error {
    return new Error(
      "Only the server's owner can use an address on the server's own network",
    );
  }

  /**
   * Look a name up, refusing private addresses. Checking here, where the connection is made,
   * leaves no moment in which the name could start to mean something else.
   */
  static lookup(
    hostname: string,
    options: Parameters<LookupFunction>[1],
    callback: Parameters<LookupFunction>[2],
  ): void {
    lookup(
      hostname,
      { ...options, all: true },
      (error: Error | null, addresses: LookupAddress[] | undefined) => {
        // A failed lookup comes without addresses.
        const [first] = addresses ?? [];
        if (error !== null || addresses === undefined || first === undefined) {
          callback(error ?? new Error("No such address"), "", 0);
        } else if (
          addresses.some(({ address }) => PublicAddresses.isPrivate(address))
        ) {
          callback(PublicAddresses.outOfBounds(), "", 0);
        } else if (options.all === true) {
          callback(null, addresses);
        } else {
          callback(null, first.address, first.family);
        }
      },
    );
  }

  /** A list of networks, each an address and how many of its bits count. */
  static #blockList(
    networks: readonly (readonly [address: string, bits: number])[],
  ): BlockList {
    const list = new BlockList();
    for (const [address, bits] of networks) {
      list.addSubnet(address, bits, isIP(address) === 6 ? "ipv6" : "ipv4");
    }
    return list;
  }
}
