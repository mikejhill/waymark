/** @file What was opened lately on this device, for the search to begin with. */

/** What each person opened lately, kept on this device. */
export class Recents {
  /** Where it is kept, for one person. */
  static readonly #prefix = "waymark.recent/";
  /** How many are remembered: more than are shown, as some may be gone by then. */
  static readonly #most = 20;

  /** The keys of what was opened lately, the latest first. */
  static keysOf(userId: string): readonly string[] {
    try {
      const kept: unknown = JSON.parse(
        window.localStorage.getItem(Recents.#prefix + userId) ?? "[]",
      );
      return Array.isArray(kept)
        ? kept.filter((key): key is string => typeof key === "string")
        : [];
    } catch {
      return [];
    }
  }

  /** Remember that something was opened. */
  static note(userId: string, key: string): void {
    const rest = Recents.keysOf(userId).filter((other) => other !== key);
    try {
      window.localStorage.setItem(
        Recents.#prefix + userId,
        JSON.stringify([key, ...rest].slice(0, Recents.#most)),
      );
    } catch {
      // A browser that keeps nothing also opens everything.
    }
  }

  /** Forget it all, as when signing out: for one person, or for everyone when nobody is signed in. */
  static forget(userId: string | null): void {
    try {
      const storage = window.localStorage;
      Array.from({ length: storage.length }, (_, index) => storage.key(index))
        .filter((key) => key !== null)
        .filter((key) => key.startsWith(Recents.#prefix + (userId ?? "")))
        .forEach((key) => {
          storage.removeItem(key);
        });
    } catch {
      // Nothing was kept.
    }
  }
}
