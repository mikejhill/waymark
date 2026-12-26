/** @file What is typed into the search, and how it is marked in what was found. */

import { Terms } from "@waymark/core";

/** A sign in front of what is typed that keeps the search to one kind. */
export interface FindScope {
  readonly sign: string;
  readonly title: string;
}

/** Reads what is typed into the search. */
export class FindText {
  /** The kinds that a sign finds; the first two are the signs of a task's line. */
  static readonly scopes: readonly FindScope[] = [
    { sign: "#", title: "Projects" },
    { sign: "@", title: "Labels" },
    { sign: ">", title: "Commands" },
  ];

  /** What is typed, without the sign that says which kind is meant. */
  static scopeOf(typed: string): {
    readonly scope: FindScope | null;
    readonly text: string;
  } {
    const line = typed.trimStart();
    const scope =
      FindText.scopes.find(({ sign }) => line.startsWith(sign)) ?? null;
    return { scope, text: (scope === null ? line : line.slice(1)).trim() };
  }

  /** The words typed, and each phrase in quotes as a whole, in lower case. */
  static wordsOf(text: string): readonly string[] {
    return text === "" ? [] : Terms.searchParts(text);
  }

  /** A title in parts, those that fit what is typed marked. */
  static markedParts(
    title: string,
    typed: string,
  ): { readonly text: string; readonly found: boolean }[] {
    const words = FindText.wordsOf(FindText.scopeOf(typed).text);
    const lower = title.toLowerCase();
    const isFound = Array.from({ length: title.length }, () => false);
    // Some letters are longer in lower case, and then the places would not be the same.
    for (const word of lower.length === title.length ? words : []) {
      const start = ` ${lower}`.indexOf(` ${word}`);
      const at = start === -1 ? lower.indexOf(word) : start;
      if (at !== -1) {
        isFound.fill(true, at, at + word.length);
      }
    }
    const parts: { text: string; found: boolean }[] = [];
    for (let index = 0; index < title.length; index += 1) {
      const found = isFound[index] === true;
      const last = parts.at(-1);
      if (last?.found === found) {
        last.text += title.charAt(index);
      } else {
        parts.push({ text: title.charAt(index), found });
      }
    }
    return parts;
  }
}
