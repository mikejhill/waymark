/** @file Finds people mentioned in a comment, written the same way as in a task line: `+name`. */

/** A name in a text, by character offsets that include the plus sign. */
export interface Mention {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** A plus sign that starts a word. */
const SIGIL = /(?<![\p{L}\p{N}_+])\+/gu;

/** A character that would continue a name. */
const NAME_CHARACTER = /^[\p{L}\p{N}_]/u;

/** Find every `+name` in a text, preferring the longest name that fits. */
export function mentionsIn(text: string, names: readonly string[]): Mention[] {
  const sorted = names
    .filter((name) => name !== "")
    .sort((a, b) => b.length - a.length);
  return [...text.matchAll(SIGIL)].flatMap(({ index }) => {
    const rest = text.slice(index + 1);
    const name = sorted.find(
      (candidate) =>
        rest.slice(0, candidate.length).toLowerCase() ===
          candidate.toLowerCase() &&
        !NAME_CHARACTER.test(rest.slice(candidate.length)),
    );
    return name === undefined
      ? []
      : [{ name, start: index, end: index + 1 + name.length }];
  });
}
