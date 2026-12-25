/** @file What was opened lately on this device, for the search to begin with. */

/** Where it is kept, for one person. */
const PREFIX = "waymark.recent/";

/** How many are remembered: more than are shown, as some may be gone by then. */
const MOST = 20;

/** The keys of what was opened lately, the latest first. */
export function recentKeys(userId: string): readonly string[] {
  try {
    const kept: unknown = JSON.parse(
      window.localStorage.getItem(PREFIX + userId) ?? "[]",
    );
    return Array.isArray(kept)
      ? kept.filter((key): key is string => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

/** Remember that something was opened. */
export function noteRecent(userId: string, key: string): void {
  const rest = recentKeys(userId).filter((other) => other !== key);
  try {
    window.localStorage.setItem(
      PREFIX + userId,
      JSON.stringify([key, ...rest].slice(0, MOST)),
    );
  } catch {
    // A browser that keeps nothing also opens everything.
  }
}

/** Forget it all, as when signing out: for one person, or for everyone when nobody is signed in. */
export function forgetRecents(userId: string | null): void {
  try {
    const storage = window.localStorage;
    Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key) => key !== null)
      .filter((key) => key.startsWith(PREFIX + (userId ?? "")))
      .forEach((key) => {
        storage.removeItem(key);
      });
  } catch {
    // Nothing was kept.
  }
}
