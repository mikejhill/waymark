/** @file What is picked beside a line, written into it. */

import {
  DateText,
  TaskLineText,
  type LineContext,
  type LineToken,
  type Task,
  type TokenKind,
} from "@waymark/core";
import type { ActionContext } from "@waymark/sync";

import { LineParts, type LineText } from "./line-parts.ts";
import type { Picks } from "./new-task.ts";
import { TaskWords } from "./say.ts";

/** What a line says with some fields picked beside it, and the task it makes with them. */
interface LineReading {
  readonly tokens: readonly LineToken[];
  readonly task: Task | null;
}

/** Reads a line with what is picked beside it. */
export type ReadLine = (line: LineText, picks: Picks) => LineReading;

/** What to write a pick with: the names there are, and how a line is read. */
export interface Wording {
  readonly state: ActionContext["state"];
  readonly now: Date;
  readonly context: LineContext;
}

/** A line, and what is picked beside it. */
export interface PickedLine {
  readonly line: LineText;
  readonly picks: Picks;
}

/** Writes what is picked beside a line into it. */
export class LinePicks {
  /** The parts of a line that say the same as each field, which go once the field is set by hand. */
  static readonly #saidBy: Readonly<Record<keyof Picks, readonly TokenKind[]>> =
    {
      projectId: ["project", "section", "assignee"],
      sectionId: ["project", "section"],
      assigneeId: ["assignee"],
      priority: ["priority"],
      labels: ["label"],
      due: ["due", "duration"],
      durationMinutes: ["due", "duration"],
      deadline: ["deadline"],
      reminders: ["reminder"],
    };
  /** Fields that are said together, so that picking one keeps what the line said of the others. */
  static readonly #together: Readonly<
    Partial<Record<keyof Picks, readonly (keyof Picks)[]>>
  > = {
    sectionId: ["projectId"],
    due: ["durationMinutes"],
    durationMinutes: ["due"],
  };
  /** The order the words of new parts are added in. */
  static readonly #order: readonly TokenKind[] = [
    "due",
    "duration",
    "deadline",
    "reminder",
    "priority",
    "project",
    "section",
    "assignee",
    "label",
  ];

  readonly #read: ReadLine;
  readonly #wording: Wording;

  constructor(read: ReadLine, wording: Wording) {
    this.#read = read;
    this.#wording = wording;
  }

  /**
   * Set a field by hand. The line says it from then on, in the place where it said something else,
   * or at its end, so that the line and its fields always agree. What no words can say, such as
   * the second of two projects with one name, is kept beside the line instead.
   */
  pick({ line, picks }: PickedLine, change: Picks): PickedLine {
    const read = this.#read;
    const wording = this.#wording;
    const before = read(line, picks);
    const { tokens } = before;
    const fields = LinePicks.#fieldsOf(change);
    const kinds = new Set(fields.flatMap((field) => LinePicks.#saidBy[field]));
    const kept = fields
      .flatMap((field) => LinePicks.#together[field] ?? [])
      .reduce<Picks>(
        (all, field) => ({ ...all, [field]: before.task?.[field] }),
        {},
      );
    // Another project has other sections and other people.
    const moved: Picks =
      change.projectId === undefined ? {} : { sectionId: null };
    const next = { ...picks, ...kept, ...moved, ...change };
    const beside = {
      line: LineParts.withoutParts(
        line,
        tokens,
        ({ kind }) => kinds.has(kind),
        (each) => read(each, next).tokens,
      ),
      picks: next,
    };
    const { task: wanted } = read(beside.line, next);
    if (wanted === null) {
      return beside;
    }
    const words = TaskWords.of(wording, wanted, wording.context);
    const without = (names: readonly (keyof Picks)[]): Picks =>
      Object.fromEntries(
        Object.entries(picks).filter(
          ([name]) => LinePicks.#isPickable(name) && !names.includes(name),
        ),
      );
    const all = [
      ...fields,
      ...fields.flatMap((field) => LinePicks.#together[field] ?? []),
    ];
    // The project is only named where the line named it, unless it takes that to say the section.
    const isNamed = tokens.some(({ kind }) => kind === "project");
    const few = new Set(
      [...kinds].filter(
        (kind) =>
          kind !== "project" || isNamed || change.projectId !== undefined,
      ),
    );
    for (const some of [few, kinds]) {
      for (const from of [line, beside.line]) {
        const said = LinePicks.#rewritten(
          from,
          from === line ? tokens : [],
          some,
          words,
        );
        const rest = without(all);
        if (LinePicks.#saysTheSame(read(said, rest).task, wanted)) {
          return { line: said, picks: rest };
        }
      }
    }
    return beside;
  }

  /** The line a new task starts with where a view gives it a place, a day, or labels: it says all of them, and the title comes after. */
  begin(given: Task | null): PickedLine {
    const empty: PickedLine = { line: { text: "", disabled: [] }, picks: {} };
    if (given === null) {
      return empty;
    }
    const { projectId, sectionId, due, labels } = given;
    const { line, picks } = [
      ...(due === null ? [] : [{ due }]),
      { projectId },
      ...(sectionId === null ? [] : [{ sectionId }]),
      ...(labels.length === 0 ? [] : [{ labels }]),
    ].reduce((picked, change) => this.pick(picked, change), empty);
    // The title is typed after them.
    return {
      line: LineParts.spliced(line, 0, line.text.search(/\S|$/), ""),
      picks,
    };
  }

  /** Whether a name is that of a field that can be picked. */
  static #isPickable(name: string): name is keyof Picks {
    return name in LinePicks.#saidBy;
  }

  /** The fields a change sets. */
  static #fieldsOf(change: Picks): (keyof Picks)[] {
    return Object.keys(change).filter((name) => LinePicks.#isPickable(name));
  }

  /** Whether two tasks that are being added say the same. */
  static #saysTheSame(a: Task | null, b: Task | null): boolean {
    const said = (task: Task | null): string =>
      JSON.stringify(
        task === null
          ? null
          : [
              task.title,
              task.projectId,
              task.sectionId,
              task.assigneeId ?? null,
              task.priority,
              [...task.labels].sort(),
              task.due === null ? null : DateText.due(task.due),
              task.durationMinutes,
              task.deadline,
              (task.reminders ?? [])
                .map((each) => TaskLineText.reminder(each))
                .sort(),
            ],
      );
    return said(a) === said(b);
  }

  /** A line with other words for some of what it says: in the place of the old ones, or at the end. */
  static #rewritten(
    line: LineText,
    tokens: readonly LineToken[],
    kinds: ReadonlySet<TokenKind>,
    words: Readonly<Record<TokenKind, readonly string[]>>,
  ): LineText {
    const left = new Map(
      LinePicks.#order.map((kind) => [kind, [...words[kind]]]),
    );
    const take = (kind: TokenKind, word: string | undefined): string => {
      const rest = left.get(kind) ?? [];
      const at = word === undefined ? 0 : rest.indexOf(word);
      return at === -1 ? "" : (rest.splice(at, 1)[0] ?? "");
    };
    const mine = tokens.filter(({ kind }) => kinds.has(kind));
    // What is there already stays; only then does a new value take an old one's place.
    const stays = new Map(
      mine.map((token) => [token, take(token.kind, token.text)]),
    );
    const isMany = (kind: TokenKind): boolean =>
      kind === "label" || kind === "reminder";
    const inPlace = mine
      .map((token) => ({
        ...token,
        words:
          stays.get(token) !== "" || isMany(token.kind)
            ? (stays.get(token) ?? "")
            : take(token.kind, undefined),
      }))
      .filter(({ text, words: next }) => next !== text)
      .sort((a, b) => b.start - a.start)
      .reduce(
        (next, { start, end, words: word }) =>
          word === ""
            ? { ...next, ...LineParts.gapless(next, start, end) }
            : LineParts.spliced(next, start, end, word),
        line,
      );
    return LinePicks.#order
      .filter((kind) => kinds.has(kind))
      .flatMap((kind) => left.get(kind) ?? [])
      .reduce((next, word) => {
        const from = next.text.trimEnd().length;
        const begun = LineParts.spliced(next, from, next.text.length, "  ");
        const kept = { ...begun, written: next.written ?? [] };
        return LineParts.spliced(kept, from + 1, from + 1, word);
      }, inPlace);
  }
}
