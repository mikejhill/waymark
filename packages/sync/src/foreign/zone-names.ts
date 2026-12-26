/** @file Time zones by the names other apps use. */

import { TimeZone } from "@waymark/core";

/** Finds time zones by the names other apps use. */
export class ZoneNames {
  /** The longest name of a time zone worth looking up. */
  static readonly #maxZoneName = 200;
  /** Zones by the names files give them. Making one is slow, and a file names its zone in every line. */
  static readonly #zones = new Map<string, TimeZone | null>();
  /** More than there are, so only a file that makes names up reaches it. */
  static readonly #maxZones = 1000;

  /** A time zone by name, or null when the name is not known. */
  static find(name: string): TimeZone | null {
    if (name === "" || name.length > ZoneNames.#maxZoneName) {
      return null;
    }
    const known = ZoneNames.#zones.get(name);
    if (known !== undefined) {
      return known;
    }
    if (ZoneNames.#zones.size >= ZoneNames.#maxZones) {
      ZoneNames.#zones.clear();
    }
    const zone = ZoneNames.#search(name);
    ZoneNames.#zones.set(name, zone);
    return zone;
  }

  /** Look a time zone up by name. */
  static #search(name: string): TimeZone | null {
    const parts = name.split("/");
    // Some apps put a path of their own before the zone's name.
    for (const part of [
      name,
      parts.slice(-3).join("/"),
      parts.slice(-2).join("/"),
    ]) {
      try {
        return new TimeZone(part);
      } catch {
        // Not a zone; a shorter name may be.
      }
    }
    return null;
  }
}
