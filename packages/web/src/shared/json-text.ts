/** @file Texts in JSON that something else wrote. */

/** Reads JSON that can be anything. */
export class JsonText {
  /** The text under some names, one inside the other, or null when it is not there. */
  static at(json: string, ...names: readonly string[]): string | null {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      return null;
    }
    for (const name of names) {
      if (typeof value !== "object" || value === null) {
        return null;
      }
      value = Reflect.get(value, name);
    }
    return typeof value === "string" ? value : null;
  }
}
