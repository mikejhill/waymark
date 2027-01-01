/** @file The words of a task line, and which of them already stand for a detail. */

import { type DateContext } from "./relative-phrase.ts";
import { type Word } from "./words.ts";

/** What a recognized part of the line sets. */
export type TokenKind =
  | "due"
  | "priority"
  | "project"
  | "section"
  | "label"
  | "assignee"
  | "deadline"
  | "duration"
  | "reminder"
  | "uncompletable";

/** A recognized part of the line, by character offsets, for highlighting and revert. */
export interface LineToken {
  readonly kind: TokenKind;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Names the parser can match after `#` and `/`. */
export interface NameContext {
  /** Project names, matched case-insensitively. */
  readonly projects: readonly string[];
  /** Section names by lowercase project name; the empty key holds the default project's sections. */
  readonly sections: ReadonlyMap<string, readonly string[]>;
  /** Names a task can be assigned to after `+`, by project name in the same way. */
  readonly people?: ReadonlyMap<string, readonly string[]> | undefined;
  /** Labels to suggest after `@`; any other word after it is a new label. */
  readonly labels?: readonly string[] | undefined;
  /** Names of teams, which filters ask for. */
  readonly teams?: readonly string[] | undefined;
}

/** Everything the parser needs besides the line. */
export interface LineContext extends DateContext, NameContext {
  /** Start offsets of tokens the user reverted to plain text. */
  readonly disabled?: readonly number[];
  /** Start offsets of words that were filled in: a name among them ends where they do. */
  readonly written?: readonly number[] | undefined;
}

/** Keeps track of which words of a line are taken. */
export class ClaimedWords {
  readonly #used = new Set<number>();
  readonly tokens: LineToken[] = [];
  readonly #line: string;
  readonly #words: readonly Word[];
  readonly #context: LineContext;

  constructor(line: string, words: readonly Word[], context: LineContext) {
    this.#line = line;
    this.#words = words;
    this.#context = context;
  }

  /** True when the word may start a token: not consumed, not reverted by the user. */
  available(index: number): boolean {
    const word = this.#words[index];
    return (
      word !== undefined &&
      !word.text.startsWith("\\") &&
      !this.#used.has(index)
    );
  }

  /** True when every word in `[start, end)` is still unused. */
  rangeFree(start: number, end: number): boolean {
    for (let index = start; index < end; index++) {
      if (this.#used.has(index)) {
        return false;
      }
    }
    return true;
  }

  /** Record a token covering words `[start, end)`; returns its text. */
  claim(kind: TokenKind, start: number, end: number): string {
    const first = this.#words[start];
    const last = this.#words[end - 1];
    if (first === undefined || last === undefined) {
      return "";
    }
    for (let index = start; index < end; index++) {
      this.#used.add(index);
    }
    const text = this.#line.slice(first.start, last.end);
    this.tokens.push({ kind, start: first.start, end: last.end, text });
    return text;
  }

  /** Whether a name that was filled in would go on into words that were typed after it. */
  runsOn(start: number, end: number): boolean {
    const { written = [] } = this.#context;
    return (
      written.includes(start) &&
      this.#words.some(
        (word) =>
          word.start > start &&
          word.start < end &&
          !written.includes(word.start),
      )
    );
  }

  /** Remove token text from the line and tidy the spacing left behind. What is in `code` stays as it is. */
  static titleWithout(line: string, tokens: readonly LineToken[]): string {
    const sorted = [...tokens].sort((a, b) => b.start - a.start);
    let title = line;
    for (const token of sorted) {
      title = `${title.slice(0, token.start)} ${title.slice(token.end)}`;
    }
    return (
      title
        .replace(/(`[^`]+`)|\s+/g, (_, code?: string) => code ?? " ")
        // Spaces are single after the line above, so one space before punctuation is enough. Both are
        // done in one pass, or a lone backslash would join the punctuation and read as an escape.
        .replace(/(`[^`]+`)|(^|\s)\\(?=\S)| ([,.;:!?])(?=\s|$)/g, "$1$2$3")
        .trim()
    );
  }
}
