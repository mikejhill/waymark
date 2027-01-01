/** @file The task line parser: turns one line of text into a task draft and the tokens it recognized. */

import { Dates } from "../dates/index.ts";
import type { Due, Priority, Reminder } from "../model/index.ts";
import {
  ClaimedWords,
  type TokenKind,
  type LineToken,
  type LineContext,
} from "./claimed-words.ts";
import { DatePhrases } from "./date-phrase.ts";
import { DuePhrases, type DueMatch } from "./due-phrase.ts";
import { DurationPhrases } from "./duration-phrase.ts";
import { Words, type Match, type Word } from "./words.ts";

/** The task a line describes. Null fields were not mentioned. */
export interface TaskDraft {
  readonly title: string;
  readonly priority: Priority | null;
  readonly projectName: string | null;
  readonly sectionName: string | null;
  readonly labels: readonly string[];
  readonly assigneeName: string | null;
  readonly due: Due | null;
  readonly deadline: string | null;
  readonly durationMinutes: number | null;
  readonly reminders: readonly Reminder[];
  readonly uncompletable: boolean;
  readonly tokens: readonly LineToken[];
}

/** Reads one task line, and keeps track of which words are taken. */
export class TaskLineParser {
  static readonly #priority = /^p([1-4])$/;
  static readonly #uncompletablePrefix = "* ";
  static readonly #priorities: readonly Priority[] = [1, 2, 3, 4];

  readonly #line: string;
  readonly #words: readonly Word[];
  readonly #context: LineContext;
  readonly #claimed: ClaimedWords;
  readonly #due: DuePhrases;

  private constructor(line: string, context: LineContext) {
    this.#line = line;
    this.#words = TaskLineParser.#wordsOf(line, context);
    this.#context = context;
    this.#due = new DuePhrases(this.#words, context);
    this.#claimed = new ClaimedWords(line, this.#words, context);
  }

  /**
   * Parse one task line.
   *
   * Recognized parts become tokens and are removed from the title. Projects, sections, and
   * people are recognized only when they exist; labels are always recognized. Words the user reverted (by
   * start offset in `context.disabled`) and words written with a leading backslash (`\\tom`)
   * stay plain text; the backslash is dropped from the title.
   */
  static parse(line: string, context: LineContext): TaskDraft {
    return new TaskLineParser(line, context).#draft();
  }

  /** The task the line describes, claiming one part of it after another. */
  #draft(): TaskDraft {
    const uncompletable = this.#claimUncompletable();
    const projectName = this.#claimName("#", "project", this.#context.projects);
    const sections = TaskLineParser.#namesIn(
      this.#context.sections,
      projectName,
    );
    const sectionName = this.#claimName("/", "section", sections);
    const people = TaskLineParser.#namesIn(this.#context.people, projectName);
    const assigneeName = this.#claimName("+", "assignee", people);
    const labels = this.#claimLabels();
    const priority = this.#claimPriority();
    const deadline = this.#claimDeadline();
    const reminders = this.#claimReminders();
    const duration = this.#claimDuration();
    const due = this.#claimDue();
    return {
      title: ClaimedWords.titleWithout(this.#line, this.#claimed.tokens),
      priority,
      projectName,
      sectionName,
      labels,
      assigneeName,
      due: due?.due ?? null,
      deadline,
      durationMinutes: duration ?? due?.time?.durationMinutes ?? null,
      reminders,
      uncompletable,
      tokens: [...this.#claimed.tokens].sort((a, b) => a.start - b.start),
    };
  }

  /**
   * The words of a line. One the user reverted, or that is in `code`, reads as if it had a backslash,
   * so no phrase goes on over it.
   */
  static #wordsOf(line: string, { disabled = [] }: LineContext): Word[] {
    const code = [...line.matchAll(/`[^`]+`/g)].map(({ 0: text, index }) => ({
      start: index,
      end: index + text.length,
    }));
    return Words.split(line).map((word) =>
      disabled.includes(word.start) ||
      code.some(({ start, end }) => word.start > start && word.start < end)
        ? { ...word, text: `\\${word.text}`, lower: `\\${word.lower}` }
        : word,
    );
  }

  /** Whether a word between two offsets, after the one at the first, was kept as text. */
  static #keepsText(
    { disabled = [] }: LineContext,
    start: number,
    end: number,
  ): boolean {
    return disabled.some((offset) => offset > start && offset < end);
  }

  /** Find a known name that the text after the sigil at `word` starts with, longest first. */
  #knownName(index: number, names: readonly string[]): Match<string> | null {
    const word = this.#words[index];
    if (word === undefined) {
      return null;
    }
    const rest = this.#line.slice(word.start + 1).toLowerCase();
    const sorted = [...names].sort((a, b) => b.length - a.length);
    for (const name of sorted) {
      const lower = name.toLowerCase();
      const boundary = rest.charAt(lower.length);
      const endOffset = word.start + 1 + lower.length;
      if (
        rest.startsWith(lower) &&
        (boundary === "" || /\s/.test(boundary)) &&
        !TaskLineParser.#keepsText(this.#context, word.start, endOffset) &&
        !this.#claimed.runsOn(word.start, endOffset)
      ) {
        const end = this.#words.findIndex((w) => w.start >= endOffset);
        return { value: name, end: end === -1 ? this.#words.length : end };
      }
    }
    return null;
  }

  /** Claim the first `sigil`-prefixed known name, such as `#Home Improvement`. */
  #claimName(
    sigil: string,
    kind: TokenKind,
    names: readonly string[],
  ): string | null {
    for (let index = 0; index < this.#words.length; index++) {
      const word = this.#words[index];
      if (
        word === undefined ||
        !this.#claimed.available(index) ||
        !word.text.startsWith(sigil)
      ) {
        continue;
      }
      const match = this.#knownName(index, names);
      if (match !== null && this.#claimed.rangeFree(index, match.end)) {
        this.#claimed.claim(kind, index, match.end);
        return match.value;
      }
    }
    return null;
  }

  /** Claim every `@label` word. */
  #claimLabels(): string[] {
    const labels: string[] = [];
    this.#words.forEach((word, index) => {
      const name = /^@([^\s@#{}]+)$/.exec(word.text)?.[1];
      if (
        name !== undefined &&
        this.#claimed.available(index) &&
        !labels.includes(name)
      ) {
        this.#claimed.claim("label", index, index + 1);
        labels.push(name);
      }
    });
    return labels;
  }

  /** Claim the first `p1`..`p4` word. */
  #claimPriority(): Priority | null {
    for (let index = 0; index < this.#words.length; index++) {
      const match = TaskLineParser.#priority.exec(Words.at(this.#words, index));
      const priority = TaskLineParser.#priorities.find(
        (value) => value === Number(match?.[1]),
      );
      if (priority !== undefined && this.#claimed.available(index)) {
        this.#claimed.claim("priority", index, index + 1);
        return priority;
      }
    }
    return null;
  }

  /** Claim `for 30m` style durations. */
  #claimDuration(): number | null {
    for (let index = 0; index < this.#words.length; index++) {
      if (
        Words.at(this.#words, index) !== "for" ||
        !this.#claimed.available(index)
      ) {
        continue;
      }
      const match = DurationPhrases.durationAt(this.#words, index + 1);
      if (match !== null && this.#claimed.rangeFree(index, match.end)) {
        this.#claimed.claim("duration", index, match.end);
        return match.value;
      }
    }
    return null;
  }

  /** Claim a `{date}` deadline. */
  #claimDeadline(): string | null {
    const open = this.#words.findIndex(
      (word, index) =>
        word.text.startsWith("{") && this.#claimed.available(index),
    );
    if (open === -1) {
      return null;
    }
    const close = this.#words.findIndex(
      (word, index) => index >= open && word.text.endsWith("}"),
    );
    if (close === -1 || !this.#claimed.rangeFree(open, close + 1)) {
      return null;
    }
    const first = this.#words[open];
    const last = this.#words[close];
    if (first === undefined || last === undefined) {
      return null;
    }
    const inner = Words.split(this.#line.slice(first.start + 1, last.end - 1));
    const date = new DatePhrases(inner, this.#context).dateAt(0);
    if (date?.end !== inner.length) {
      return null;
    }
    this.#claimed.claim("deadline", open, close + 1);
    return Dates.format(date.value);
  }

  /** Claim the first due phrase in the line. */
  #claimDue(): DueMatch | null {
    for (let index = 0; index < this.#words.length; index++) {
      if (!this.#claimed.available(index)) {
        continue;
      }
      const match = this.#due.at(index);
      if (match !== null && this.#claimed.rangeFree(index, match.end)) {
        const text = this.#claimed.claim("due", index, match.end);
        return { ...match.value, due: { ...match.value.due, text } };
      }
    }
    return null;
  }

  /** Read `!30m`, `!0m`, or `!` with a date and time, at one word index. */
  #reminderAt(index: number): Match<Reminder> | null {
    const word = this.#words[index];
    if (word === undefined || !/^![^!]/.test(word.text)) {
      return null;
    }
    // The rest of the phrase reads like any date or duration once the sigil is gone.
    const words = this.#words.with(index, {
      ...word,
      text: word.text.slice(1),
      lower: word.lower.slice(1),
    });
    if (/^0(m|min|mins)$/.test(Words.at(words, index))) {
      return { value: { kind: "before", minutes: 0 }, end: index + 1 };
    }
    const before = DurationPhrases.durationAt(words, index);
    if (before !== null) {
      return {
        value: { kind: "before", minutes: before.value },
        end: before.end,
      };
    }
    const match = new DuePhrases(words, this.#context).at(index);
    if (match === null || match.value.due.time === null) {
      return null;
    }
    const last = words[match.end - 1];
    const text = this.#line.slice(word.start + 1, last?.end);
    return {
      value: { kind: "at", due: { ...match.value.due, text } },
      end: match.end,
    };
  }

  /** Claim every `!` reminder. */
  #claimReminders(): Reminder[] {
    const reminders: Reminder[] = [];
    for (let index = 0; index < this.#words.length; index++) {
      const match = this.#claimed.available(index)
        ? this.#reminderAt(index)
        : null;
      if (match !== null && this.#claimed.rangeFree(index, match.end)) {
        this.#claimed.claim("reminder", index, match.end);
        reminders.push(match.value);
      }
    }
    return reminders;
  }

  /** Mark the uncompletable `* ` prefix, if present. */
  #claimUncompletable(): boolean {
    if (
      !this.#line.startsWith(TaskLineParser.#uncompletablePrefix) ||
      !this.#claimed.available(0)
    ) {
      return false;
    }
    this.#claimed.claim("uncompletable", 0, 1);
    return true;
  }

  /** The names known in a project, or with null, in the default one. */
  static #namesIn(
    names: ReadonlyMap<string, readonly string[]> | undefined,
    projectName: string | null,
  ): readonly string[] {
    return names?.get(projectName?.toLowerCase() ?? "") ?? [];
  }
}
