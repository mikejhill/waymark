/** @file How well a title fits what was typed. */

/**
 * How well a title fits some words: 0 when it is them, 1 when it starts with them, 2 when each
 * starts a word of it, 3 when they are anywhere in it; null for no fit.
 * @param words - In lower case.
 */
export function fitOf(title: string, words: readonly string[]): number | null {
  const text = title.toLowerCase();
  if (!words.every((word) => text.includes(word))) {
    return null;
  }
  const phrase = words.join(" ");
  if (text.startsWith(phrase)) {
    return text === phrase ? 0 : 1;
  }
  return words.every((word) => ` ${text}`.includes(` ${word}`)) ? 2 : 3;
}
