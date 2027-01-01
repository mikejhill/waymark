/** @file The query language parser: boolean operators over terms, with commas separating lists. */

import type { DateContext, NameContext } from "../grammar/index.ts";
import { QueryError } from "../shared/errors.ts";
import { TermSplitter } from "./splitter.ts";
import { TermParser } from "./term-parser.ts";
import type { Term } from "./terms.ts";
import { QueryTokenizer, type QueryToken } from "./tokenizer.ts";

/** A parsed query expression. */
export type QueryNode =
  | {
      readonly kind: "and";
      readonly left: QueryNode;
      readonly right: QueryNode;
    }
  | { readonly kind: "or"; readonly left: QueryNode; readonly right: QueryNode }
  | { readonly kind: "not"; readonly operand: QueryNode }
  | {
      readonly kind: "term";
      readonly term: Term;
      readonly start: number;
      readonly end: number;
    };

/** Recursive-descent parser over the token list. */
export class QueryParser {
  readonly #tokens: readonly QueryToken[];
  readonly #context: DateContext;
  readonly #length: number;
  #index = 0;

  private constructor(
    tokens: readonly QueryToken[],
    context: DateContext,
    length: number,
  ) {
    this.#tokens = tokens;
    this.#context = context;
    this.#length = length;
  }

  /** Parse every comma-separated list. */
  parseLists(): QueryNode[] {
    const lists = [this.#parseOr()];
    while (this.#acceptOp(",")) {
      lists.push(this.#parseOr());
    }
    const extra = this.#tokens[this.#index];
    if (extra !== undefined) {
      throw new QueryError(
        "Expected an operator such as & or |",
        extra.start,
        extra.kind === "text" ? extra.end : extra.start + 1,
      );
    }
    return lists;
  }

  /**
   * Parse a query into one expression per comma-separated list. Terms with only a space between
   * them all have to match, as with `&`; a known name keeps the spaces that are in it.
   * @throws QueryError with the position of the first problem.
   */
  static parse(
    query: string,
    context: DateContext & Partial<NameContext>,
  ): QueryNode[] {
    if (query.trim() === "") {
      throw new QueryError("Enter a filter, such as today | overdue", 0);
    }
    return new QueryParser(
      new QueryTokenizer(new TermSplitter(context)).tokenize(query),
      context,
      query.length,
    ).parseLists();
  }

  /** Consume an operator token when it is next. */
  #acceptOp(value: string): boolean {
    const token = this.#tokens[this.#index];
    if (token?.kind === "op" && token.value === value) {
      this.#index++;
      return true;
    }
    return false;
  }

  /** `a | b`. */
  #parseOr(): QueryNode {
    let left = this.#parseAnd();
    while (this.#acceptOp("|")) {
      left = { kind: "or", left, right: this.#parseAnd() };
    }
    return left;
  }

  /** `a & b`, or `a b`. */
  #parseAnd(): QueryNode {
    let left = this.#parseNot();
    while (this.#acceptOp("&") || this.#isAtTerm()) {
      left = { kind: "and", left, right: this.#parseNot() };
    }
    return left;
  }

  /** Whether another term begins here, without a sign between it and the one before. */
  #isAtTerm(): boolean {
    const token = this.#tokens[this.#index];
    return (
      token?.kind === "text" || token?.value === "!" || token?.value === "("
    );
  }

  /** `!a`. */
  #parseNot(): QueryNode {
    if (this.#acceptOp("!")) {
      return { kind: "not", operand: this.#parseNot() };
    }
    return this.#parsePrimary();
  }

  /** `(a)` or a term. */
  #parsePrimary(): QueryNode {
    const token = this.#tokens[this.#index];
    if (token === undefined) {
      throw new QueryError("Expected a filter here", this.#length);
    }
    if (this.#acceptOp("(")) {
      const inner = this.#parseOr();
      if (!this.#acceptOp(")")) {
        throw new QueryError(
          "Close the parenthesis that starts here",
          token.start,
          token.start + 1,
        );
      }
      return inner;
    }
    if (token.kind === "op") {
      throw new QueryError(
        `Unexpected "${token.value}"`,
        token.start,
        token.start + 1,
      );
    }
    this.#index++;
    return {
      kind: "term",
      term: new TermParser(this.#context).parse(token.value, token),
      start: token.start,
      end: token.end,
    };
  }
}
