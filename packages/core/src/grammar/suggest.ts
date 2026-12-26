/** @file What to offer while a name is being typed after `#`, `/`, `@`, or `+` in a task line. */

import { type LineContext, type LineToken } from "./claimed-words.ts";
import { TaskLineParser } from "./task-line.ts";
import { Words, type Word } from "./words.ts";

/** The parts of a line that are names someone can pick. */
export type SuggestedKind = "project" | "section" | "label" | "assignee";

/** The names that fit what is typed at the caret. */
export interface Suggestions {
  readonly kind: SuggestedKind;
  /** Where the sigil is; the typed name ends at `end`. */
  readonly start: number;
  readonly end: number;
  /** The name of the same kind already in the line, which a choice takes the place of. */
  readonly replaces: Span | null;
  /** Known names, best match first. */
  readonly names: readonly string[];
  /** A new name to offer, or null when what is typed is known or cannot be one. */
  readonly create: string | null;
  /** Whether the first choice is likely enough to take with Enter. */
  readonly eager: boolean;
}

/** A stretch of the line. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** A name being typed: where it is, and the text of it so far. */
interface TypedName {
  readonly kind: SuggestedKind;
  readonly start: number;
  readonly end: number;
  readonly typed: string;
  /** Whether it has a space in it, so it can only be a name of several words. */
  readonly spaced: boolean;
}

/** Finds the names to offer for what is being typed. */
export class NameSuggestions {
  static readonly #kinds: ReadonlyMap<string, SuggestedKind> = new Map([
    ["#", "project"],
    ["/", "section"],
    ["@", "label"],
    ["+", "assignee"],
  ]);
  /** The longest name a project or section can have. */
  static readonly #maxPlaceName = 120;
  /** More words than this after `#` or `/` are the rest of the title, not a name. */
  static readonly #maxNameWords = 5;

  /** What to offer at the caret, or null when no name is being typed there. */
  static at(
    line: string,
    caret: number,
    context: LineContext,
  ): Suggestions | null {
    const name = NameSuggestions.#nameAt(line, caret, context);
    if (name === null) {
      return null;
    }
    const { kind, typed, spaced, start, end } = name;
    const { projectName, tokens } = TaskLineParser.parse(line, context);
    const names = NameSuggestions.#fitting(
      NameSuggestions.#namesOf(kind, context, projectName),
      typed.toLowerCase(),
    );
    const known = tokens.find((token) => token.start === start);
    const finished = NameSuggestions.#isFinished(
      typed,
      names,
      spaced && known !== undefined && known.end <= caret,
    );
    const create = finished
      ? null
      : NameSuggestions.#newName(kind, typed, context);
    return names.length === 0 && create === null
      ? null
      : {
          kind,
          start,
          // With the caret inside a name of several words, all of it is replaced.
          end: Math.max(end, known?.end ?? 0),
          replaces: NameSuggestions.#otherOf(kind, tokens, start),
          names,
          create,
          eager: !finished && NameSuggestions.#isEager(kind, typed, names),
        };
  }

  /** The word with a sigil that the caret is in or after, nearest first. */
  static #sigilWord(
    line: string,
    caret: number,
    disabled: readonly number[],
  ): Word | undefined {
    return Words.split(line).findLast(
      (word) =>
        word.start < caret &&
        NameSuggestions.#kinds.has(word.text.charAt(0)) &&
        !disabled.includes(word.start),
    );
  }

  /** How well a name fits: 0 when it starts with the typed text, null when it does not fit. */
  static #rank(name: string, typed: string): number | null {
    const lower = name.toLowerCase();
    if (lower.startsWith(typed)) {
      return 0;
    }
    // After a space only a name that goes on the same way can still be meant.
    if (/\s/.test(typed)) {
      return null;
    }
    if (lower.split(/\s+/).some((word) => word.startsWith(typed))) {
      return 1;
    }
    return lower.includes(typed) ? 2 : null;
  }

  /** The names that fit, best first, each once. */
  static #fitting(names: readonly string[], typed: string): string[] {
    return [...new Set(names)]
      .flatMap((name) => {
        const fit = NameSuggestions.#rank(name, typed);
        return fit === null ? [] : [{ name, fit }];
      })
      .sort((a, b) =>
        a.fit === b.fit ? a.name.localeCompare(b.name) : a.fit - b.fit,
      )
      .map(({ name }) => name);
  }

  /** Every name of a kind that the line could use. */
  static #namesOf(
    kind: SuggestedKind,
    context: LineContext,
    projectName: string | null,
  ): readonly string[] {
    const project = (projectName ?? "").toLowerCase();
    const names = {
      project: context.projects,
      section: context.sections.get(project),
      assignee: context.people?.get(project),
      label: context.labels,
    };
    return names[kind] ?? [];
  }

  /** The typed text as a new project, section, or label, when it can be one. */
  static #newName(
    kind: SuggestedKind,
    typed: string,
    context: LineContext,
  ): string | null {
    const name = typed.trim();
    if (kind === "label") {
      return /^[^\s@#{}]{1,60}$/.test(typed) ? name : null;
    }
    if (
      kind === "assignee" ||
      name === "" ||
      name.length > NameSuggestions.#maxPlaceName
    ) {
      return null;
    }
    const [, ...more] = name.split(/\s+/);
    // `#Garden tomorrow` is a name and a date, not a name of two words.
    return more.length < NameSuggestions.#maxNameWords &&
      TaskLineParser.parse(more.join(" "), context).tokens.length === 0
      ? name
      : null;
  }

  /** Whether Enter should take the first choice: there is a good one, and the name is not finished. */
  static #isEager(
    kind: SuggestedKind,
    typed: string,
    names: readonly string[],
  ): boolean {
    return (
      // A name with the text only somewhere inside it is a guess, not what is meant.
      names.some(
        (name) => (NameSuggestions.#rank(name, typed.toLowerCase()) ?? 2) < 2,
      ) ||
      // A new place is meant when it reads like a name; `#42` is more likely a number.
      ((kind === "project" || kind === "section") &&
        names.length === 0 &&
        /\p{L}/u.test(typed) &&
        !/\s/.test(typed))
    );
  }

  /** Whether a name is finished: spelled out in full, or recognized before the caret. */
  static #isFinished(
    typed: string,
    names: readonly string[],
    recognized: boolean,
  ): boolean {
    return (
      recognized ||
      names.some((name) => name.toLowerCase() === typed.toLowerCase())
    );
  }

  /** Whether a sign is part of another name, as the "/QA" in a project called "Design /QA" is. */
  static #isInsideAnother(
    tokens: readonly LineToken[],
    start: number,
  ): boolean {
    return tokens.some((token) => token.start < start && token.end > start);
  }

  /** Whether the caret is after a name that was filled in, where the title is typed. */
  static #isPast(
    tokens: readonly LineToken[],
    start: number,
    caret: number,
    { written = [] }: LineContext,
  ): boolean {
    return (
      written.includes(start) &&
      tokens.some((token) => token.start === start && token.end < caret)
    );
  }

  /** Whether what is typed is not the name that begins with a sign: the sign is part of another, or the name is done. */
  static #isOther(
    line: string,
    start: number,
    caret: number,
    context: LineContext,
  ): boolean {
    const { tokens } = TaskLineParser.parse(line, context);
    return (
      NameSuggestions.#isInsideAnother(tokens, start) ||
      NameSuggestions.#isPast(tokens, start, caret, context)
    );
  }

  /** The name being typed at the caret. */
  static #nameAt(
    line: string,
    caret: number,
    context: LineContext,
  ): TypedName | null {
    const word = NameSuggestions.#sigilWord(
      line,
      caret,
      context.disabled ?? [],
    );
    const kind = NameSuggestions.#kinds.get(word?.text.charAt(0) ?? "");
    if (
      word === undefined ||
      kind === undefined ||
      NameSuggestions.#isOther(line, word.start, caret, context)
    ) {
      return null;
    }
    const typed = line.slice(word.start + 1, caret);
    const spaced = /\s/.test(typed);
    return {
      kind,
      start: word.start,
      // The rest of a word the caret is inside belongs to the name.
      end: /\s$/.test(typed)
        ? caret
        : caret + (/^[^\s,]*/.exec(line.slice(caret))?.[0].length ?? 0),
      typed,
      spaced,
    };
  }

  /** A name of a kind a task has one of, elsewhere in the line. */
  static #otherOf(
    kind: SuggestedKind,
    tokens: readonly LineToken[],
    start: number,
  ): Span | null {
    return kind === "label"
      ? null
      : (tokens.find((token) => token.kind === kind && token.start !== start) ??
          null);
  }
}

/** A line, its caret, and the offsets in it that are kept as text. */
export interface LineEdit {
  readonly line: string;
  readonly caret: number;
  readonly disabled: readonly number[];
}

/** Changes to a task line that keep track of the offsets in it. */
export class LineEdits {
  /** The line after a name is picked, with the caret behind it. */
  static pick(
    line: string,
    { start, end, replaces, names }: Suggestions,
    name: string,
    disabled: readonly number[] = [],
  ): LineEdit {
    const spaces = (at: number): number =>
      /^\s*/.exec(line.slice(at))?.[0].length ?? 0;
    // "#Home" before "Improvement" would be read as the longer name, so that word is escaped.
    const after = line.slice(end).trimStart();
    const isLonger = names.some(
      (other) =>
        other.length > name.length &&
        `${name} ${after} `.toLowerCase().startsWith(`${other.toLowerCase()} `),
    );
    const text = `${line.charAt(start)}${name} ${isLonger ? "\\" : ""}`;
    const picked = LineEdits.#splice(
      { line, caret: 0, disabled },
      { start, end: end + spaces(end) },
      text,
    );
    const edit = { ...picked, caret: start + text.length };
    if (replaces === null) {
      return edit;
    }
    // A task has one project, section, and person, so the old one goes.
    const shift = replaces.start > start ? edit.line.length - line.length : 0;
    return LineEdits.#splice(
      edit,
      {
        start: replaces.start + shift,
        end: replaces.end + spaces(replaces.end) + shift,
      },
      "",
    );
  }

  /**
   * Where offsets in a line are after someone edits it; those inside the edit are gone.
   * @param before - The line before the edit.
   * @param after - The line after it.
   * @param caret - Where the caret is afterwards. An edit ends there, which the texts alone do
   *   not always show: "#a #b" can come from typing "#a " before "#b" or "a #" inside it.
   * @param offsets - The offsets to move.
   */
  static moveOffsets(
    before: string,
    after: string,
    caret: number,
    offsets: readonly number[],
  ): readonly number[] {
    const most = Math.min(before.length, after.length);
    const isEnd = before.endsWith(after.slice(caret));
    let tail = isEnd ? Math.min(after.length - caret, most) : 0;
    let head = 0;
    while (head < most - tail && before[head] === after[head]) {
      head++;
    }
    while (
      !isEnd &&
      tail < most - head &&
      before.at(-1 - tail) === after.at(-1 - tail)
    ) {
      tail++;
    }
    return offsets.flatMap((offset) => {
      if (offset < head) {
        return [offset];
      }
      return offset >= before.length - tail
        ? [offset + after.length - before.length]
        : [];
    });
  }

  /** Put `text` in place of a stretch of the line, and move every offset after it along. */
  static #splice(edit: LineEdit, { start, end }: Span, text: string): LineEdit {
    const shift = text.length - (end - start);
    const moved = (offset: number): number =>
      offset >= end ? offset + shift : offset;
    return {
      line: `${edit.line.slice(0, start)}${text}${edit.line.slice(end)}`,
      caret: moved(edit.caret),
      disabled: edit.disabled
        .filter((offset) => offset < start || offset >= end)
        .map(moved),
    };
  }
}
