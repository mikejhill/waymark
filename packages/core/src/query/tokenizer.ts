/** @file Splits a query into operators and terms, honoring quotes and backslash escapes. */

import { QueryError } from "../shared/errors.ts";

/** A lexical token of the query language. */
export type QueryToken =
  | {
      readonly kind: "op";
      readonly value: "&" | "|" | "!" | "(" | ")" | ",";
      readonly start: number;
    }
  | {
      readonly kind: "text";
      readonly value: string;
      readonly start: number;
      readonly end: number;
    };

/** A word of a query: what a quote or a backslash holds together is one. */
export interface QueryWord {
  /** The word without its backslashes. */
  readonly value: string;
  /** The space before it. */
  readonly gap: string;
  readonly start: number;
  readonly end: number;
  /** Whether it can begin a term: not when its first character is quoted or escaped. */
  readonly open: boolean;
}

/** Splits the words between two operators into terms. */
interface RunSplitter {
  /** The terms of some words, with the "not" that stands before one. */
  split(words: readonly QueryWord[]): readonly QueryToken[];
}

const OPERATOR_VALUES = ["&", "|", "!", "(", ")", ","] as const;

/** Splits a query into operators and terms. */
export class QueryTokenizer {
  static readonly #operators: ReadonlySet<string> = new Set(OPERATOR_VALUES);

  readonly #splitter: RunSplitter;

  constructor(splitter: RunSplitter) {
    this.#splitter = splitter;
  }

  /** Split a query into operator and text tokens. */
  tokenize(query: string): QueryToken[] {
    const tokens: QueryToken[] = [];
    let index = 0;
    while (index < query.length) {
      const char = query.charAt(index);
      if (/\s/.test(char)) {
        index++;
        continue;
      }
      const op = OPERATOR_VALUES.find((value) => value === char);
      if (op !== undefined) {
        tokens.push({ kind: "op", value: op, start: index });
        index++;
        continue;
      }
      const run = QueryTokenizer.#readRun(query, index);
      tokens.push(...this.#splitter.split(run));
      index = run.at(-1)?.end ?? query.length;
    }
    return tokens;
  }

  /** The words up to the next operator. */
  static #readRun(query: string, start: number): QueryWord[] {
    const words: QueryWord[] = [];
    let index = start;
    while (index < query.length) {
      const gap = /^\s*/.exec(query.slice(index))?.[0] ?? "";
      const word = QueryTokenizer.#readWord(
        query,
        index + gap.length,
        words.length > 0,
      );
      if (word.end === index + gap.length) {
        break;
      }
      words.push({ ...word, gap: words.length === 0 ? "" : gap });
      index = word.end;
    }
    return words;
  }

  /** Whether an operator is at a place; after other text, `!` is one only before a parenthesis. */
  static #isOperator(query: string, index: number, follows: boolean): boolean {
    const char = query.charAt(index);
    return char === "!" && follows
      ? /^!\s*\(/.test(query.slice(index))
      : QueryTokenizer.#operators.has(char);
  }

  /** Read one word, up to a space or an operator; empty when there is none. After another word, `!` is part of it. */
  static #readWord(
    query: string,
    start: number,
    follows: boolean,
  ): Omit<QueryWord, "gap"> {
    let value = "";
    let index = start;
    while (index < query.length) {
      const char = query.charAt(index);
      if (
        /\s/.test(char) ||
        QueryTokenizer.#isOperator(query, index, follows || value !== "")
      ) {
        break;
      }
      if (char === '"') {
        const quoted = QueryTokenizer.#readQuoted(query, index);
        value += `"${quoted.text}"`;
        index = quoted.next;
        continue;
      }
      value += char === "\\" ? query.charAt(index + 1) : char;
      index += char === "\\" ? 2 : 1;
    }
    return {
      value,
      start,
      end: Math.min(index, query.length),
      open: !/^["\\]/.test(query.charAt(start)),
    };
  }

  /** Read a quoted run starting at `index`; returns the text and the index after the closing quote. */
  static #readQuoted(
    query: string,
    index: number,
  ): { text: string; next: number } {
    const close = query.indexOf('"', index + 1);
    if (close === -1) {
      throw new QueryError(
        "Close the quote that starts here",
        index,
        index + 1,
      );
    }
    return { text: query.slice(index + 1, close), next: close + 1 };
  }
}
