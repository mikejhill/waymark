/** @file A task while it is being added: what its line says, what was picked beside it, and its sub-tasks (P1). */

import {
  DateText,
  TaskLineText,
  LineEdits,
  TaskLineParser,
  type LineContext,
  type LineToken,
  type Task,
  type TaskDraft,
  type TokenKind,
} from "@waymark/core";
import {
  TaskLineActions,
  CommandRunner,
  ReadingContexts,
  Access,
  type ActionContext,
  type AddDefaults,
  type Command,
} from "@waymark/sync";

import { wordsFor } from "./say.ts";

/** Fields picked by hand. One that is not there follows the line, and then the view. */
export type Picks = {
  readonly [
    Field in
      | "projectId"
      | "sectionId"
      | "assigneeId"
      | "priority"
      | "labels"
      | "due"
      | "durationMinutes"
      | "deadline"
      | "reminders"
  ]?: Task[Field] | undefined;
};

/** Everything about a new task besides its line. */
export interface NewTaskExtra {
  readonly description: string;
  readonly picks: Picks;
  /** The lines of its sub-tasks, in order. */
  readonly subTasks: readonly string[];
  /** The section it is added in, unless it says another. */
  readonly sectionId?: string;
}

/** A sub-task's defaults: it goes where its task is. */
const NOTHING_ELSE: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** What a view gives, with what was picked in its place. */
function withPicks(defaults: AddDefaults, picks: Picks): AddDefaults {
  return {
    projectId: picks.projectId ?? defaults.projectId,
    sectionId:
      picks.sectionId === undefined ? defaults.sectionId : picks.sectionId,
    due: picks.due === undefined ? defaults.due : null,
    labels: picks.labels ?? defaults.labels,
  };
}

/** What a line says, with what was picked wherever it says nothing. */
function filledIn(draft: TaskDraft, picks: Picks): TaskDraft {
  return {
    ...draft,
    priority: draft.priority ?? picks.priority ?? null,
    due: draft.due ?? picks.due ?? null,
    durationMinutes: draft.durationMinutes ?? picks.durationMinutes ?? null,
    deadline: draft.deadline ?? picks.deadline ?? null,
    reminders: [...(picks.reminders ?? []), ...draft.reminders],
  };
}

/** Who was picked, where the line names nobody and they are in the task's project. */
function pickedAssignee(
  { state }: ActionContext,
  task: Task,
  draft: TaskDraft,
  { assigneeId }: Picks,
): string | null {
  if (assigneeId === undefined || draft.assigneeName !== null) {
    return task.assigneeId ?? null;
  }
  const members = new Access(state).membersOf(task.projectId);
  return members.some(({ userId }) => userId === assigneeId)
    ? assigneeId
    : null;
}

/** The commands for the task itself, without its sub-tasks, and the task. */
function madeOf(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
  { description, picks, sectionId }: Omit<NewTaskExtra, "subTasks">,
): { readonly commands: readonly Command[]; readonly task: Task | null } {
  const from = sectionId === undefined ? defaults : { ...defaults, sectionId };
  let task: Task | null = null;
  const commands = new TaskLineActions(context)
    .add(filledIn(draft, picks), withPicks(from, picks), { description })
    .map((command): Command => {
      if (command.type !== "put" || command.target.kind !== "task") {
        return command;
      }
      const { value } = command.target;
      task = {
        ...value,
        assigneeId: pickedAssignee(context, value, draft, picks),
      };
      return { ...command, target: { kind: "task", value: task } };
    });
  return { commands, task };
}

/** The task as it would be added now, for its fields to show. */
export function newTaskSoFar(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
  picks: Picks,
): Task | null {
  // Its place among others is not shown, and looking for it takes long in a long list.
  const state = { ...context.state, task: new Map<string, Task>() };
  const extra = { description: "", picks };
  return madeOf({ ...context, state }, draft, defaults, extra).task;
}

/** Read the line of a sub-task, where a place is only text, as it goes where its task is. */
export function subTaskContext(
  { state, now }: Pick<ActionContext, "state" | "now">,
  projectId: string,
): LineContext {
  return {
    ...new ReadingContexts(state).forLine(now, [], projectId),
    projects: [],
    sections: new Map<string, readonly string[]>(),
  };
}

/** Commands adding a task with everything said about it, and its sub-tasks under it. */
export function newTask(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
  extra: NewTaskExtra,
): Command[] {
  const { commands, task } = madeOf(context, draft, defaults, extra);
  if (task === null) {
    return [];
  }
  const reading = subTaskContext(context, task.projectId);
  const all = [...commands];
  let state = context.state;
  let applied = 0;
  for (const line of extra.subTasks) {
    // Each is added after the ones before it, and finds the labels they made.
    state = all
      .slice(applied)
      .reduce(
        (now, command) => CommandRunner.applyTo(now, command).state,
        state,
      );
    applied = all.length;
    all.push(
      ...new TaskLineActions({ ...context, state }).add(
        TaskLineParser.parse(line, reading),
        NOTHING_ELSE,
        { parentId: task.id },
      ),
    );
  }
  return all;
}

/** The changes some commands make to one task, to keep as picks. */
export function picksIn(commands: readonly Command[]): Picks {
  return commands.reduce<Picks>(
    (picks, command) =>
      command.type === "update" && command.target.kind === "task"
        ? { ...picks, ...command.target.changes }
        : picks,
    {},
  );
}

/** The parts of a line that say the same as each field, which go once the field is set by hand. */
const SAID_BY: Readonly<Record<keyof Picks, readonly TokenKind[]>> = {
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
const TOGETHER: Readonly<
  Partial<Record<keyof Picks, readonly (keyof Picks)[]>>
> = {
  sectionId: ["projectId"],
  due: ["durationMinutes"],
  durationMinutes: ["due"],
};

/** Whether a name is that of a field that can be picked. */
function isPickable(name: string): name is keyof Picks {
  return name in SAID_BY;
}

/** The fields a change sets. */
function fieldsOf(change: Picks): (keyof Picks)[] {
  return Object.keys(change).filter(isPickable);
}

/** A line and the offsets of its words kept as text. */
export interface LineText {
  readonly text: string;
  readonly disabled: readonly number[];
  /** Where the words begin that picking a field wrote, rather than someone typing. */
  readonly written?: readonly number[];
}

/** Take parts out of a line, with the space after each. */
export function without(
  line: LineText,
  tokens: readonly LineToken[],
): LineText {
  return [...tokens]
    .sort((a, b) => b.start - a.start)
    .reduce(({ text, disabled, written = [] }, { start, end }): LineText => {
      const before = text.slice(0, start);
      const after = text.slice(end).trimStart();
      const next = after === "" ? before.trimEnd() : `${before}${after}`;
      const moved = (offsets: readonly number[]): readonly number[] =>
        LineEdits.moveOffsets(
          text,
          next,
          Math.min(start, next.length),
          offsets,
        );
      return {
        text: next,
        disabled: moved(disabled),
        written: moved(written),
      };
    }, line);
}

/** The offsets of the words in a part of a line. */
export function wordOffsets({
  start,
  text,
}: Pick<LineToken, "start" | "text">): number[] {
  return [...text.matchAll(/[^\s,]+/g)].map((word) => start + word.index);
}

/** What a line says with some fields picked beside it, and the task it makes with them. */
interface LineReading {
  readonly tokens: readonly LineToken[];
  readonly task: Task | null;
}

/** Reads a line with what is picked beside it. */
export type ReadLine = (line: LineText, picks: Picks) => LineReading;

/** Take parts out of a line. Its words that meant nothing beside them still do not, whatever they are next to now. */
function withoutParts(
  line: LineText,
  tokens: readonly LineToken[],
  isGone: (token: LineToken) => boolean,
  read: (line: LineText) => readonly LineToken[],
): LineText {
  const said = new Set(tokens.flatMap(wordOffsets));
  const plain = wordOffsets({ start: 0, text: line.text }).filter(
    (offset) => !said.has(offset),
  );
  const gone = tokens.filter(isGone);
  const stillPlain = new Set(
    without({ ...line, disabled: plain }, gone).disabled,
  );
  let next = without(line, gone);
  const wronglyRead = (): number[] =>
    read(next)
      .flatMap(wordOffsets)
      .filter(
        (offset) => stillPlain.has(offset) && !next.disabled.includes(offset),
      );
  // A second priority counts once the first is gone, and so may a third.
  for (let more = wronglyRead(); more.length > 0; more = wronglyRead()) {
    next = { ...next, disabled: [...next.disabled, ...more] };
  }
  return next;
}

/** Whether two tasks that are being added say the same. */
function saysTheSame(a: Task | null, b: Task | null): boolean {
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

/** Put words in place of a stretch of a line; the offsets after it move along. */
function spliced(
  { text, disabled, written = [] }: LineText,
  start: number,
  end: number,
  words: string,
): Required<LineText> {
  const shift = words.length - (end - start);
  const moved = (offsets: readonly number[]): readonly number[] =>
    offsets
      .filter((offset) => offset < start || offset >= end)
      .map((offset) => (offset >= end ? offset + shift : offset));
  return {
    text: `${text.slice(0, start)}${words}${text.slice(end)}`,
    disabled: moved(disabled),
    written: [...moved(written), ...wordOffsets({ start, text: words })],
  };
}

/** The order the words of new parts are added in. */
const ORDER: readonly TokenKind[] = [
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

/** A line with other words for some of what it says: in the place of the old ones, or at the end. */
function rewritten(
  line: LineText,
  tokens: readonly LineToken[],
  kinds: ReadonlySet<TokenKind>,
  words: Readonly<Record<TokenKind, readonly string[]>>,
): LineText {
  const left = new Map(ORDER.map((kind) => [kind, [...words[kind]]]));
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
          ? { ...next, ...gapless(next, start, end) }
          : spliced(next, start, end, word),
      line,
    );
  return ORDER.filter((kind) => kinds.has(kind))
    .flatMap((kind) => left.get(kind) ?? [])
    .reduce((next, word) => {
      const from = next.text.trimEnd().length;
      const begun = spliced(next, from, next.text.length, "  ");
      const kept = { ...begun, written: next.written ?? [] };
      return spliced(kept, from + 1, from + 1, word);
    }, inPlace);
}

/** Take a stretch out of a line with the space after it. */
function gapless(line: LineText, start: number, end: number): LineText {
  const space = /^\s*/.exec(line.text.slice(end))?.[0].length ?? 0;
  return spliced(line, start, end + space, "");
}

/** Kinds of parts of which a line has one at most. */
const SINGLE: ReadonlySet<TokenKind> = new Set([
  "due",
  "duration",
  "deadline",
  "priority",
  "project",
  "section",
  "assignee",
]);

/** A typed time that a picked day goes with, though they stand apart, or undefined. */
function timeFor(
  line: LineText,
  day: LineToken,
  read: (line: LineText) => readonly LineToken[],
): LineToken | undefined {
  const typed = read({
    ...line,
    disabled: [...line.disabled, ...wordOffsets(day)],
  }).find(({ kind }) => kind === "due");
  if (typed === undefined) {
    return undefined;
  }
  const text = `${typed.text} ${day.text}`;
  const [both] = read({ text, disabled: [] });
  return both?.kind === "due" && both.text === text ? typed : undefined;
}

/**
 * The words that a pick or a page wrote, and that something typed since says otherwise: what
 * someone types counts.
 * @param caret - Where someone is typing. A word that ends there may go on: "fri" can become "fries".
 */
export function overridden(
  line: LineText,
  read: (line: LineText) => readonly LineToken[],
  caret?: number,
): readonly LineToken[] {
  const written = new Set(line.written);
  if (written.size === 0) {
    return [];
  }
  const readWithout = (offsets: readonly number[]): readonly LineToken[] =>
    read({ ...line, disabled: [...line.disabled, ...offsets] });
  const typed = wordOffsets({ start: 0, text: line.text }).filter(
    (offset) => !written.has(offset),
  );
  const own = readWithout(typed).filter((token) => written.has(token.start));
  // "at 5pm" typed beside a picked "tomorrow" is one time with it, until a day is typed too.
  const whole = read(line);
  const isShared = (token: LineToken): boolean =>
    whole.some(
      (each) =>
        each.kind === token.kind &&
        each.start <= token.start &&
        each.end >= token.end &&
        wordOffsets(each).some((offset) => !written.has(offset)),
    ) && timeFor(line, token, read) !== undefined;
  const gone = own.filter(
    (token) =>
      SINGLE.has(token.kind) &&
      !isShared(token) &&
      readWithout(wordOffsets(token)).some(
        ({ kind, start, end }) =>
          kind === token.kind && !written.has(start) && end !== caret,
      ),
  );
  // Another project has other sections and other people.
  return gone.some(({ kind }) => kind === "project")
    ? own.filter(
        (token) =>
          gone.includes(token) ||
          token.kind === "section" ||
          token.kind === "assignee",
      )
    : gone;
}

/** A line without some of its parts, each with the space after it, and with what is around them as it was. */
function cutOut(
  line: LineText,
  tokens: readonly LineToken[],
): Required<LineText> {
  return [...tokens]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (next, { start, end }) => ({
        written: [],
        ...gapless(next, start, end),
      }),
      { written: [], ...line },
    );
}

/**
 * A line in which what was typed counts: the words it says otherwise are gone, and a picked day
 * stands beside a time typed for it.
 * @param caret - Where someone is typing, which stays between the same words.
 */
export function settle(
  line: LineText,
  read: (line: LineText) => readonly LineToken[],
  caret?: number,
): { readonly line: Required<LineText>; readonly caret: number } {
  // The end is of use while there is no caret, and a day needs no waiting for its time.
  const all = overridden(line, read);
  const day = all.find(({ kind }) => kind === "due");
  const time = day && timeFor(line, day, read);
  const gone = overridden(line, read, caret).filter((token) =>
    time === undefined ? true : token.start !== day?.start,
  );
  const cut = time === undefined || day === undefined ? gone : [...gone, day];
  const at = caret ?? line.text.length;
  const before = (offset: number): number =>
    cutOut(
      { text: line.text.slice(0, offset), disabled: [] },
      cut.filter(({ end }) => end <= offset),
    ).text.length;
  const settled = cutOut(line, cut);
  if (time === undefined || day === undefined) {
    return { line: settled, caret: before(at) };
  }
  const to = before(time.end);
  return {
    line: spliced(settled, to, to, ` ${day.text}`),
    caret: before(at) + (before(at) > to ? day.text.length + 1 : 0),
  };
}

/** What to write a pick with: the names there are, and how a line is read. */
export interface Wording {
  readonly state: ActionContext["state"];
  readonly now: Date;
  readonly context: LineContext;
}

/**
 * Set a field by hand. The line says it from then on, in the place where it said something else,
 * or at its end, so that the line and its fields always agree. What no words can say, such as
 * the second of two projects with one name, is kept beside the line instead.
 */
export function pick(
  line: LineText,
  picks: Picks,
  change: Picks,
  read: ReadLine,
  wording: Wording,
): { readonly line: LineText; readonly picks: Picks } {
  const before = read(line, picks);
  const { tokens } = before;
  const fields = fieldsOf(change);
  const kinds = new Set(fields.flatMap((field) => SAID_BY[field]));
  const kept = fields
    .flatMap((field) => TOGETHER[field] ?? [])
    .reduce<Picks>(
      (all, field) => ({ ...all, [field]: before.task?.[field] }),
      {},
    );
  // Another project has other sections and other people.
  const moved: Picks =
    change.projectId === undefined ? {} : { sectionId: null };
  const next = { ...picks, ...kept, ...moved, ...change };
  const beside = {
    line: withoutParts(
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
  const words = wordsFor(wording, wanted, wording.context);
  const without = (names: readonly (keyof Picks)[]): Picks =>
    Object.fromEntries(
      Object.entries(picks).filter(
        ([name]) => isPickable(name) && !names.includes(name),
      ),
    );
  const all = [...fields, ...fields.flatMap((field) => TOGETHER[field] ?? [])];
  // The project is only named where the line named it, unless it takes that to say the section.
  const isNamed = tokens.some(({ kind }) => kind === "project");
  const few = new Set(
    [...kinds].filter(
      (kind) => kind !== "project" || isNamed || change.projectId !== undefined,
    ),
  );
  for (const some of [few, kinds]) {
    for (const from of [line, beside.line]) {
      const said = rewritten(from, from === line ? tokens : [], some, words);
      const rest = without(all);
      if (saysTheSame(read(said, rest).task, wanted)) {
        return { line: said, picks: rest };
      }
    }
  }
  return beside;
}

/** The line a new task starts with where a view gives it a place, a day, or labels: it says all of them, and the title comes after. */
export function beginLine(
  read: ReadLine,
  given: Task | null,
  wording: Wording,
): { readonly line: LineText; readonly picks: Picks } {
  const empty = { line: { text: "", disabled: [] }, picks: {} };
  if (given === null) {
    return empty;
  }
  const { projectId, sectionId, due, labels } = given;
  const { line, picks } = [
    ...(due === null ? [] : [{ due }]),
    { projectId },
    ...(sectionId === null ? [] : [{ sectionId }]),
    ...(labels.length === 0 ? [] : [{ labels }]),
  ].reduce<ReturnType<typeof pick>>(
    ({ line, picks }, change) => pick(line, picks, change, read, wording),
    empty,
  );
  // The title is typed after them.
  return { line: spliced(line, 0, line.text.search(/\S|$/), ""), picks };
}
