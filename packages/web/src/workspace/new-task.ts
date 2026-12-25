/** @file A task while it is being added: what its line says, what was picked beside it, and its sub-tasks (P1). */

import {
  offsetsAfterEdit,
  parseTaskLine,
  type LineToken,
  type Task,
  type TaskDraft,
  type TokenKind,
} from "@waymark/core";
import {
  addTask,
  applyCommand,
  lineContextFor,
  membersOf,
  type ActionContext,
  type AddDefaults,
  type Command,
} from "@waymark/sync";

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
  const members = membersOf(state, task.projectId);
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
  const commands = addTask(
    context,
    filledIn(draft, picks),
    withPicks(from, picks),
    { description },
  ).map((command): Command => {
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
): ReturnType<typeof lineContextFor> {
  return {
    ...lineContextFor(state, now, [], projectId),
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
      .reduce((now, command) => applyCommand(now, command).state, state);
    applied = all.length;
    all.push(
      ...addTask(
        { ...context, state },
        parseTaskLine(line, reading),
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
}

/** Take parts out of a line, with the space after each. */
export function without(
  line: LineText,
  tokens: readonly LineToken[],
): LineText {
  return [...tokens]
    .sort((a, b) => b.start - a.start)
    .reduce(({ text, disabled }, { start, end }): LineText => {
      const before = text.slice(0, start);
      const after = text.slice(end).trimStart();
      const next = after === "" ? before.trimEnd() : `${before}${after}`;
      return {
        text: next,
        disabled: offsetsAfterEdit(
          text,
          next,
          Math.min(start, next.length),
          disabled,
        ),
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

/** Reads a line with what is picked beside it. */
export type ReadLine = (line: LineText, picks: Picks) => readonly LineToken[];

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

/**
 * Set a field by hand. What the line said of it goes, so that there is one answer, and what it
 * said along with it is kept.
 */
export function pick(
  line: LineText,
  read: ReadLine,
  picks: Picks,
  soFar: Task,
  change: Picks,
): { readonly line: LineText; readonly picks: Picks } {
  const fields = fieldsOf(change);
  const kinds = new Set(fields.flatMap((field) => SAID_BY[field]));
  const kept = fields
    .flatMap((field) => TOGETHER[field] ?? [])
    .reduce<Picks>((all, field) => ({ ...all, [field]: soFar[field] }), {});
  // Another project has other sections and other people.
  const moved: Picks =
    change.projectId === undefined ? {} : { sectionId: null };
  const next = { ...picks, ...kept, ...moved, ...change };
  return {
    line: withoutParts(
      line,
      read(line, picks),
      ({ kind }) => kinds.has(kind),
      (each) => read(each, next),
    ),
    picks: next,
  };
}
