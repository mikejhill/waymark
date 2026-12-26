/** @file The task line parser: turns one line of text into a task draft and the tokens it recognized. */

import { formatIsoDate, formatTime } from "../dates/index.js";
import type { Due, Priority, Reminder } from "../model/index.js";

import {
  parseDate,
  parseDateTime,
  type DateContext,
  type TimeValue,
} from "./date-phrase.js";
import { parseRecurrence } from "./recurrence-phrase.js";
import { splitWords, wordAt, type Match, type Word } from "./words.js";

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
}

/** Everything the parser needs besides the line. */
export interface LineContext extends DateContext, NameContext {
  /** Start offsets of tokens the user reverted to plain text. */
  readonly disabled?: readonly number[];
  /** Start offsets of words that were filled in: a name among them ends where they do. */
  readonly written?: readonly number[] | undefined;
}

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

const PRIORITY = /^p([1-4])$/;
const DURATION_PART = /^(\d+(?:\.\d+)?)(h|hr|hrs|hours?|m|min|mins|minutes?)$/;
const UNCOMPLETABLE_PREFIX = "* ";

/** Mutable working state while scanning one line. */
interface Scan {
  readonly line: string;
  readonly words: readonly Word[];
  readonly context: LineContext;
  readonly used: boolean[];
  readonly tokens: LineToken[];
}

/** The words of a line. One the user reverted reads as if it had a backslash, so no phrase goes on over it. */
function wordsOf(line: string, { disabled = [] }: LineContext): Word[] {
  return splitWords(line).map((word) =>
    disabled.includes(word.start)
      ? { ...word, text: `\\${word.text}`, lower: `\\${word.lower}` }
      : word,
  );
}

/** True when the word may start a token: not consumed, not reverted by the user. */
function available(scan: Scan, index: number): boolean {
  const word = scan.words[index];
  return (
    word !== undefined &&
    !word.text.startsWith("\\") &&
    scan.used[index] !== true
  );
}

/** True when every word in `[start, end)` is still unused. */
function rangeFree(scan: Scan, start: number, end: number): boolean {
  for (let index = start; index < end; index++) {
    if (scan.used[index] === true) {
      return false;
    }
  }
  return true;
}

/** Record a token covering words `[start, end)`; returns its text. */
function claim(
  scan: Scan,
  kind: TokenKind,
  start: number,
  end: number,
): string {
  const first = scan.words[start];
  const last = scan.words[end - 1];
  if (first === undefined || last === undefined) {
    return "";
  }
  for (let index = start; index < end; index++) {
    scan.used[index] = true;
  }
  const text = scan.line.slice(first.start, last.end);
  scan.tokens.push({ kind, start: first.start, end: last.end, text });
  return text;
}

/** Whether a word between two offsets, after the one at the first, was kept as text. */
function keepsText(
  { disabled = [] }: LineContext,
  start: number,
  end: number,
): boolean {
  return disabled.some((offset) => offset > start && offset < end);
}

/** Whether a name that was filled in would go on into words that were typed after it. */
function runsOn(scan: Scan, start: number, end: number): boolean {
  const { written = [] } = scan.context;
  return (
    written.includes(start) &&
    scan.words.some(
      (word) =>
        word.start > start && word.start < end && !written.includes(word.start),
    )
  );
}

/** Find a known name that the text after the sigil at `word` starts with, longest first. */
function knownName(
  scan: Scan,
  index: number,
  names: readonly string[],
): Match<string> | null {
  const word = scan.words[index];
  if (word === undefined) {
    return null;
  }
  const rest = scan.line.slice(word.start + 1).toLowerCase();
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const lower = name.toLowerCase();
    const boundary = rest.charAt(lower.length);
    const endOffset = word.start + 1 + lower.length;
    if (
      rest.startsWith(lower) &&
      (boundary === "" || /\s/.test(boundary)) &&
      !keepsText(scan.context, word.start, endOffset) &&
      !runsOn(scan, word.start, endOffset)
    ) {
      const end = scan.words.findIndex((w) => w.start >= endOffset);
      return { value: name, end: end === -1 ? scan.words.length : end };
    }
  }
  return null;
}

/** Claim the first `sigil`-prefixed known name, such as `#Home Improvement`. */
function claimName(
  scan: Scan,
  sigil: string,
  kind: TokenKind,
  names: readonly string[],
): string | null {
  for (let index = 0; index < scan.words.length; index++) {
    const word = scan.words[index];
    if (
      word === undefined ||
      !available(scan, index) ||
      !word.text.startsWith(sigil)
    ) {
      continue;
    }
    const match = knownName(scan, index, names);
    if (match !== null && rangeFree(scan, index, match.end)) {
      claim(scan, kind, index, match.end);
      return match.value;
    }
  }
  return null;
}

/** Claim every `@label` word. */
function claimLabels(scan: Scan): string[] {
  const labels: string[] = [];
  scan.words.forEach((word, index) => {
    const name = /^@([^\s@#{}]+)$/.exec(word.text)?.[1];
    if (
      name !== undefined &&
      available(scan, index) &&
      !labels.includes(name)
    ) {
      claim(scan, "label", index, index + 1);
      labels.push(name);
    }
  });
  return labels;
}

const PRIORITIES: readonly Priority[] = [1, 2, 3, 4];

/** Claim the first `p1`..`p4` word. */
function claimPriority(scan: Scan): Priority | null {
  for (let index = 0; index < scan.words.length; index++) {
    const match = PRIORITY.exec(wordAt(scan.words, index));
    const priority = PRIORITIES.find((value) => value === Number(match?.[1]));
    if (priority !== undefined && available(scan, index)) {
      claim(scan, "priority", index, index + 1);
      return priority;
    }
  }
  return null;
}

/** Read `30m`, `1h`, `1.5 hours`, or `1h30m` as minutes. */
function durationAt(
  words: readonly Word[],
  index: number,
): Match<number> | null {
  const word = wordAt(words, index);
  const joined = /^(\d+)h(\d+)m$/.exec(word);
  if (joined !== null) {
    return {
      value: Number(joined[1]) * 60 + Number(joined[2]),
      end: index + 1,
    };
  }
  const single = DURATION_PART.exec(word);
  if (single !== null) {
    return toMinutes(single, index + 1);
  }
  if (!/^\d+(\.\d+)?$/.test(word)) {
    return null;
  }
  return toMinutes(
    DURATION_PART.exec(`${word}${wordAt(words, index + 1)}`),
    index + 2,
  );
}

/** Convert a duration regex match to minutes. */
function toMinutes(
  match: RegExpExecArray | null,
  end: number,
): Match<number> | null {
  if (match === null) {
    return null;
  }
  const amount = Number(match[1]);
  const minutes = (match[2] ?? "").startsWith("h") ? amount * 60 : amount;
  return minutes > 0 ? { value: Math.round(minutes), end } : null;
}

/** Claim `for 30m` style durations. */
function claimDuration(scan: Scan): number | null {
  for (let index = 0; index < scan.words.length; index++) {
    if (wordAt(scan.words, index) !== "for" || !available(scan, index)) {
      continue;
    }
    const match = durationAt(scan.words, index + 1);
    if (match !== null && rangeFree(scan, index, match.end)) {
      claim(scan, "duration", index, match.end);
      return match.value;
    }
  }
  return null;
}

/** Claim a `{date}` deadline. */
function claimDeadline(scan: Scan): string | null {
  const open = scan.words.findIndex(
    (word, index) => word.text.startsWith("{") && available(scan, index),
  );
  if (open === -1) {
    return null;
  }
  const close = scan.words.findIndex(
    (word, index) => index >= open && word.text.endsWith("}"),
  );
  if (close === -1 || !rangeFree(scan, open, close + 1)) {
    return null;
  }
  const first = scan.words[open];
  const last = scan.words[close];
  if (first === undefined || last === undefined) {
    return null;
  }
  const inner = splitWords(scan.line.slice(first.start + 1, last.end - 1));
  const date = parseDate(inner, 0, scan.context);
  if (date?.end !== inner.length) {
    return null;
  }
  claim(scan, "deadline", open, close + 1);
  return formatIsoDate(date.value);
}

/** A due date found in the line, before it is turned into a `Due`. */
interface DueMatch {
  readonly due: Due;
  readonly time: TimeValue | null;
}

/** Try a recurrence, then a plain date or time, at one word index. */
function dueAt(
  words: readonly Word[],
  index: number,
  context: LineContext,
): Match<DueMatch> | null {
  const recurrence = parseRecurrence(words, index, context);
  if (recurrence !== null) {
    const { rule, first, time } = recurrence.value;
    return {
      value: {
        due: {
          date: formatIsoDate(first),
          time: time === null ? null : formatTime(time.minutes),
          recurrence: rule,
          text: "",
        },
        time,
      },
      end: recurrence.end,
    };
  }
  const dateTime = parseDateTime(words, index, context);
  if (dateTime === null) {
    return null;
  }
  const { date, time } = dateTime.value;
  return {
    value: {
      due: {
        date: formatIsoDate(date),
        time: time === null ? null : formatTime(time.minutes),
        recurrence: null,
        text: "",
      },
      time,
    },
    end: dateTime.end,
  };
}

/** Claim the first due phrase in the line. */
function claimDue(scan: Scan): DueMatch | null {
  for (let index = 0; index < scan.words.length; index++) {
    if (!available(scan, index)) {
      continue;
    }
    const match = dueAt(scan.words, index, scan.context);
    if (match !== null && rangeFree(scan, index, match.end)) {
      const text = claim(scan, "due", index, match.end);
      return { ...match.value, due: { ...match.value.due, text } };
    }
  }
  return null;
}

/** Read `!30m`, `!0m`, or `!` with a date and time, at one word index. */
function reminderAt(scan: Scan, index: number): Match<Reminder> | null {
  const word = scan.words[index];
  if (word === undefined || !/^![^!]/.test(word.text)) {
    return null;
  }
  // The rest of the phrase reads like any date or duration once the sigil is gone.
  const words = scan.words.with(index, {
    ...word,
    text: word.text.slice(1),
    lower: word.lower.slice(1),
  });
  if (/^0(m|min|mins)$/.test(wordAt(words, index))) {
    return { value: { kind: "before", minutes: 0 }, end: index + 1 };
  }
  const before = durationAt(words, index);
  if (before !== null) {
    return {
      value: { kind: "before", minutes: before.value },
      end: before.end,
    };
  }
  const match = dueAt(words, index, scan.context);
  if (match === null || match.value.due.time === null) {
    return null;
  }
  const last = words[match.end - 1];
  const text = scan.line.slice(word.start + 1, last?.end);
  return {
    value: { kind: "at", due: { ...match.value.due, text } },
    end: match.end,
  };
}

/** Claim every `!` reminder. */
function claimReminders(scan: Scan): Reminder[] {
  const reminders: Reminder[] = [];
  for (let index = 0; index < scan.words.length; index++) {
    const match = available(scan, index) ? reminderAt(scan, index) : null;
    if (match !== null && rangeFree(scan, index, match.end)) {
      claim(scan, "reminder", index, match.end);
      reminders.push(match.value);
    }
  }
  return reminders;
}

/** Remove token text from the line and tidy the spacing left behind. */
function titleWithout(line: string, tokens: readonly LineToken[]): string {
  const sorted = [...tokens].sort((a, b) => b.start - a.start);
  let title = line;
  for (const token of sorted) {
    title = `${title.slice(0, token.start)} ${title.slice(token.end)}`;
  }
  return (
    title
      .replace(/\s+/g, " ")
      // Spaces are single after the line above, so one space before punctuation is enough.
      .replace(/ ([,.;:!?])(?=\s|$)/g, "$1")
      .replace(/(^|\s)\\(?=\S)/g, "$1")
      .trim()
  );
}

/** Mark the uncompletable `* ` prefix, if present. */
function claimUncompletable(scan: Scan): boolean {
  if (!scan.line.startsWith(UNCOMPLETABLE_PREFIX) || !available(scan, 0)) {
    return false;
  }
  claim(scan, "uncompletable", 0, 1);
  return true;
}

/** The names known in a project, or with null, in the default one. */
function namesIn(
  names: ReadonlyMap<string, readonly string[]> | undefined,
  projectName: string | null,
): readonly string[] {
  return names?.get(projectName?.toLowerCase() ?? "") ?? [];
}

/**
 * Parse one task line.
 *
 * Recognized parts become tokens and are removed from the title. Projects, sections, and
 * people are recognized only when they exist; labels are always recognized. Words the user reverted (by
 * start offset in `context.disabled`) and words written with a leading backslash (`\\tom`)
 * stay plain text; the backslash is dropped from the title.
 */
export function parseTaskLine(line: string, context: LineContext): TaskDraft {
  const words = wordsOf(line, context);
  const scan: Scan = {
    line,
    words,
    context,
    used: words.map(() => false),
    tokens: [],
  };
  const uncompletable = claimUncompletable(scan);
  const projectName = claimName(scan, "#", "project", context.projects);
  const sections = namesIn(context.sections, projectName);
  const sectionName = claimName(scan, "/", "section", sections);
  const people = namesIn(context.people, projectName);
  const assigneeName = claimName(scan, "+", "assignee", people);
  const labels = claimLabels(scan);
  const priority = claimPriority(scan);
  const deadline = claimDeadline(scan);
  const reminders = claimReminders(scan);
  const duration = claimDuration(scan);
  const due = claimDue(scan);
  return {
    title: titleWithout(line, scan.tokens),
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
    tokens: [...scan.tokens].sort((a, b) => a.start - b.start),
  };
}
