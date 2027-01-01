/** @file Tells the terms of a query apart where only spaces are between them. */

import type { DateContext, NameContext } from "../grammar/index.ts";
import { TermParser } from "./term-parser.ts";
import type { QueryToken, QueryWord } from "./tokenizer.ts";

/** Reads the words between two operators. What was read of a place is kept, so that long queries stay quick. */
class WordRun {
  /** How many words a term without a name has at most, as in "date before: 5 January 2027 at 5 pm". */
  static readonly #mostWords = 10;
  /** What begins a term wherever it is. */
  static readonly #keyed =
    /^(?:(?:due|date|deadline|created)(?:\s+(?:before|after))?|search|team)\s*:/i;
  static readonly #sigil = /^(?:##?|[@/+])(?=[^\s#@/+])/;
  static readonly #named = /^(?:##?|[@/+]|team:)/i;

  readonly #words: readonly QueryWord[];
  readonly #terms: TermParser;
  readonly #names: NamePatterns;
  /** How many words the longest term without a name has, by where it begins. */
  readonly #plain = new Map<number, number>();
  /** Up to where there are only terms without names, one after another. */
  #plainUntil = 0;
  /** Where the next term with a sign begins, as far as that was looked for. */
  #nextSigned = 0;

  constructor(
    words: readonly QueryWord[],
    terms: TermParser,
    names: NamePatterns,
  ) {
    this.#words = words;
    this.#terms = terms;
    this.#names = names;
  }

  /** The terms, with the "not" that stands before one. */
  tokens(): QueryToken[] {
    const tokens: QueryToken[] = [];
    let index = 0;
    while (index < this.#words.length) {
      const { start = 0 } = this.#words[index] ?? {};
      if (this.#isLoneNot(index)) {
        tokens.push({ kind: "op", value: "!", start });
        index++;
        continue;
      }
      const not = this.#isNot(index) ? 1 : 0;
      if (not === 1) {
        tokens.push({ kind: "op", value: "!", start });
      }
      const end = this.#endOf(index);
      tokens.push({
        kind: "text",
        value: this.#text(index, end),
        start: start + not,
        end: this.#words[end - 1]?.end ?? 0,
      });
      index = end;
    }
    return tokens;
  }

  /** Where the term that begins at a word ends. */
  #endOf(from: number): number {
    const first = this.#text(from, from + 1);
    if (/^search:/i.test(first)) {
      // What is searched for is any text.
      return this.#words.length;
    }
    const sign = WordRun.#named.exec(first)?.[0];
    return sign === undefined
      ? this.#endOfPlain(from)
      : this.#endOfName(from, sign);
  }

  /** Where a term with a name ends: after the longest name in use, or else where another term begins. */
  #endOfName(from: number, sign: string): number {
    const known = this.#names.of(sign);
    // The name can come after a space.
    const least = this.#text(from, from + 1) === sign ? 2 : 1;
    let end = Math.min(from + least + known.mostWords, this.#words.length);
    for (; end >= from + least; end--) {
      // After a name in use, a sign by itself begins the next term, as in "@work # Home".
      const isEnd =
        end === this.#words.length ||
        this.#isLoneSign(end) ||
        this.#beginsTerm(end);
      if (isEnd && known.has(this.#text(from, end).slice(sign.length))) {
        return end;
      }
    }
    let first = from + least;
    while (first < this.#words.length && !this.#beginsTerm(first)) {
      first++;
    }
    return Math.min(first, this.#words.length);
  }

  /** Where a term without a name ends; at the next sign when the words up to it are not all terms. */
  #endOfPlain(from: number): number {
    const limit = this.#nextSign(from);
    let at = Math.max(from, this.#plainUntil);
    while (at < limit) {
      const size = this.#isLoneNot(at) ? 1 : this.#longestPlain(at);
      if (size === 0) {
        return limit;
      }
      at += size;
    }
    this.#plainUntil = at;
    return from + this.#longestPlain(from);
  }

  /** Where the next term with a sign begins, after a word. */
  #nextSign(from: number): number {
    if (this.#nextSigned <= from) {
      this.#nextSigned = from + 1;
      while (
        this.#nextSigned < this.#words.length &&
        !this.#isSigned(this.#nextSigned) &&
        !this.#isLoneSign(this.#nextSigned)
      ) {
        this.#nextSigned++;
      }
    }
    return this.#nextSigned;
  }

  /** How many words the longest term without a name has that begins at a word; zero for none. */
  #longestPlain(from: number): number {
    const known = this.#plain.get(from);
    if (known !== undefined) {
      return known;
    }
    let size = 0;
    if (
      this.#words[from]?.open === true &&
      !WordRun.#named.test(this.#text(from, from + 1))
    ) {
      size = Math.min(this.#words.length - from, WordRun.#mostWords);
      while (size > 0 && !this.#terms.reads(this.#text(from, from + size))) {
        size--;
      }
    }
    this.#plain.set(from, size);
    return size;
  }

  /** Whether a term begins at a word. */
  #beginsTerm(index: number): boolean {
    return (
      this.#isLoneNot(index) ||
      this.#isSigned(index) ||
      this.#longestPlain(index) > 0
    );
  }

  /** Whether a word begins a term by its sign, or by a colon after it. */
  #isSigned(index: number): boolean {
    if (this.#words[index]?.open !== true) {
      return false;
    }
    const text = this.#text(index, index + 3);
    return WordRun.#sigil.test(text) || WordRun.#keyed.test(text);
  }

  /** Whether a word is a sign with its name after a space, as in "# Home". Only a name can have one in it. */
  #isLoneSign(index: number): boolean {
    const word = this.#words[index];
    return (
      word?.open === true &&
      /^!?(?:##?|[@/+])$/.test(word.value) &&
      index + 1 < this.#words.length
    );
  }

  /** Whether a word is a "not" by itself, before another term. */
  #isLoneNot(index: number): boolean {
    const word = this.#words[index];
    return (
      index > 0 &&
      word?.open === true &&
      word.value === "!" &&
      index + 1 < this.#words.length &&
      (this.#isLoneSign(index + 1) || this.#beginsTerm(index + 1))
    );
  }

  /** Whether a word has a "not" before it. */
  #isNot(index: number): boolean {
    const word = this.#words[index];
    return index > 0 && word?.open === true && /^![^!]/.test(word.value);
  }

  /** Words as they were written, without what is before the first, its "not" included. */
  #text(from: number, to: number): string {
    const text = this.#words
      .slice(from, to)
      .map(({ gap, value }, index) => (index === 0 ? value : gap + value))
      .join("");
    return this.#isNot(from) ? text.slice(1) : text;
  }
}

/** The names in use for a sign. */
class KnownNames {
  readonly #names: readonly string[];
  /** How many words the longest has. */
  readonly mostWords: number;

  constructor(names: readonly string[]) {
    this.#names = names;
    this.mostWords = names.reduce(
      (most, name) => Math.max(most, name.split(/\s+/).length),
      0,
    );
  }

  /** Whether what was written, perhaps with a `*`, is one of them. */
  has(written: string): boolean {
    const pattern = TermParser.namePattern(written);
    return this.#names.some((name) => pattern.test(name));
  }
}

/** The names in use, by the sign before them. */
class NamePatterns {
  readonly #bySign: ReadonlyMap<string, KnownNames>;

  constructor(names: Partial<NameContext>) {
    const { projects = [], sections, labels = [], people, teams = [] } = names;
    const inProjects = new KnownNames(projects);
    this.#bySign = new Map([
      ["#", inProjects],
      ["##", inProjects],
      ["/", new KnownNames([...(sections?.values() ?? [])].flat())],
      ["@", new KnownNames(labels)],
      ["+", new KnownNames([...(people?.values() ?? [])].flat())],
      ["team:", new KnownNames(teams)],
    ]);
  }

  /** Those after a sign. */
  of(sign: string): KnownNames {
    return this.#bySign.get(sign.toLowerCase()) ?? new KnownNames([]);
  }
}

/**
 * Splits the words between two operators into terms. A name can have spaces in it, and words that
 * are terms by themselves: the longest name in use is taken, and else a name ends where a term begins.
 */
export class TermSplitter {
  readonly #terms: TermParser;
  readonly #names: NamePatterns;

  constructor(context: DateContext & Partial<NameContext>) {
    this.#terms = new TermParser(context);
    this.#names = new NamePatterns(context);
  }

  /** The terms of a run of words, with the "not" that stands before one. */
  split(run: readonly QueryWord[]): QueryToken[] {
    return new WordRun(run, this.#terms, this.#names).tokens();
  }
}
