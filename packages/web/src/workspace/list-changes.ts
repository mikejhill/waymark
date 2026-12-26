/**
 * @file What a list's text changes in the list (P8). A line with a number is what had that number;
 * a line without one is new; what no line has the number of goes to the Trash. The order, the
 * sections, and what is inside what are as written.
 */

import {
  Dates,
  OrderKeys,
  TaskLineParser,
  type Section,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import {
  Assignees,
  LabelNames,
  ReadingContexts,
  MAX_TASK_DEPTH,
  Lookup,
  Destinations,
  EntityActions,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { commentsOn } from "./comments.ts";
import {
  readList,
  rowContext,
  type LineProblem,
  type ListEntry,
  type NumberedLine,
  type TaskPlace,
} from "./list-lines.ts";

/** Where new rows go and what they start with. */
export interface ListTarget {
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly dueToday: boolean;
  readonly labels: readonly string[];
}

/** One thing that saving the text does, to be read before it is done. */
export interface ListEdit {
  readonly kind: "added" | "changed" | "moved" | "deleted";
  readonly name: string;
  /** What changes, where it goes, or what goes with it. */
  readonly detail: string;
}

/** What saving a text does. */
export interface ListChange {
  readonly commands: readonly Command[];
  readonly edits: readonly ListEdit[];
  /** While there are any, the text is not for saving. */
  readonly problems: readonly LineProblem[];
}

/** An entry for a task. */
type TaskEntry = Extract<ListEntry, { kind: "task" }>;

/** An entry for a section. */
type SectionEntry = Extract<ListEntry, { kind: "section" }>;

/** The fields a task line and its description set. */
type LineFields = Pick<
  Task,
  | "title"
  | "priority"
  | "labels"
  | "assigneeId"
  | "due"
  | "deadline"
  | "durationMinutes"
  | "reminders"
  | "uncompletable"
  | "description"
>;

/** What each field is called where changes are listed. */
const FIELD_NAMES: Readonly<Record<keyof LineFields, string>> = {
  title: "title",
  due: "date",
  durationMinutes: "duration",
  deadline: "deadline",
  priority: "priority",
  labels: "labels",
  assigneeId: "assignee",
  reminders: "reminders",
  uncompletable: "checkbox",
  description: "description",
};

/** A thing to put in order: its number when it stands where it stood, and the key it has. */
interface Sortable {
  /** Null for what is new here. */
  readonly number: number | null;
  readonly order: string | null;
}

/** Which of some numbers to leave where they are, so that the fewest others have to move. */
function longestRise(numbers: readonly (number | null)[]): Set<number> {
  // ends[n] is the last of the best rise of n + 1 numbers so far.
  const ends: number[] = [];
  const before = new Map<number, number | undefined>();
  for (const number of numbers) {
    if (number === null) {
      continue;
    }
    const found = ends.findIndex((end) => end >= number);
    const at = found === -1 ? ends.length : found;
    before.set(number, ends[at - 1]);
    ends[at] = number;
  }
  const kept = new Set<number>();
  for (let at = ends.at(-1); at !== undefined; at = before.get(at)) {
    kept.add(at);
  }
  return kept;
}

/** A key after one, and before the next where that is after it too. */
function keyAfter(last: string | null, next: string | null): string {
  const isNext = last === null || next === null || next > last;
  return OrderKeys.between(last, isNext ? next : null);
}

/**
 * Keys that put things in the order given, null for each that keeps the one it has.
 * @param floor - The last key of what is in the same place but not in the text.
 */
function keysFor(
  items: readonly Sortable[],
  floor: string | null,
): (string | null)[] {
  const kept = longestRise(items.map(({ number }) => number));
  const own = items.map(({ number, order }) =>
    number !== null && kept.has(number) ? order : null,
  );
  const lastKept = own.findLastIndex((order) => order !== null);
  let last: string | null = null;
  let changed = false;
  return items.map((_, index) => {
    const order = own[index] ?? null;
    // Two devices can give the same key; then what follows something new gets one of its own.
    if (order !== null && (!changed || last === null || order > last)) {
      last = order;
      return null;
    }
    changed = true;
    if (index > lastKept) {
      last = lastOf([last, floor].filter((key) => key !== null));
    }
    last = keyAfter(
      last,
      own.slice(index + 1).find((key) => key !== null) ?? null,
    );
    return last;
  });
}

/** Whether two places are the same. */
function samePlace(a: TaskPlace, b: TaskPlace): boolean {
  return (
    a.projectId === b.projectId &&
    a.parentId === b.parentId &&
    a.sectionId === b.sectionId
  );
}

/** Where someone else put a task after the text was opened, when the text does not move it. */
function movedMeanwhile(
  task: Task | undefined,
  entry: TaskEntry | undefined,
  meant: TaskPlace,
): TaskPlace | null {
  if (
    task === undefined ||
    entry === undefined ||
    samePlace(task, entry.place) ||
    !samePlace(meant, entry.place)
  ) {
    return null;
  }
  const { parentId, projectId, sectionId } = task;
  return { parentId, projectId, sectionId };
}

/** The greatest of some keys, or null. */
function lastOf(keys: readonly string[]): string | null {
  return keys.reduce<string | null>(
    (last, key) => (last === null || key > last ? key : last),
    null,
  );
}

/** Whether something is there and not in the trash. */
function isLive(
  entity: { readonly deletedAt: string | null } | undefined,
): boolean {
  return entity?.deletedAt === null;
}

/** A section as written: one that is there, or a new one. */
interface PlannedSection {
  readonly line: Extract<NumberedLine, { kind: "section" }>;
  readonly entry: SectionEntry | undefined;
  readonly id: string;
}

/** A task as written. */
interface PlannedTask {
  readonly line: Extract<NumberedLine, { kind: "task" }>;
  readonly entry: TaskEntry | undefined;
  readonly current: Task | undefined;
  readonly id: string;
  readonly place: TaskPlace;
  readonly draft: TaskDraft;
  /** Someone else moved it meanwhile, and the text did not: it stays where they put it. */
  readonly away: boolean;
}

/** Works out what a text changes. */
class ListPlan {
  readonly #context: ActionContext;
  readonly #target: ListTarget;
  readonly #entries: readonly ListEntry[];
  readonly #commands: Command[] = [];
  readonly #edits: ListEdit[] = [];
  readonly #problems: LineProblem[] = [];
  readonly #sections: PlannedSection[] = [];
  readonly #tasks: PlannedTask[] = [];
  /** The numbers that a line has. */
  readonly #used = new Set<number>();
  /** What no line has the number of, by id. */
  readonly #gone = new Set<string>();
  /** The labels made on the way, by their lowercase name. */
  readonly #labels = new Map<string, string>();
  /** The task at each depth above the line being read, and where it goes. */
  readonly #above: { readonly id: string; readonly place: TaskPlace }[] = [];

  constructor(
    context: ActionContext,
    target: ListTarget,
    entries: readonly ListEntry[],
  ) {
    this.#context = context;
    this.#target = target;
    this.#entries = entries;
  }

  /** What the text changes. */
  apply(text: string): ListChange {
    const { lines, problems } = readList(text);
    const written = new Set(lines.map(({ number }) => number));
    for (const { id, number } of this.#entries) {
      if (!written.has(number)) {
        this.#gone.add(id);
      }
    }
    for (const line of lines) {
      if (line.kind === "section") {
        this.#readSection(line);
      } else {
        this.#readTask(line);
      }
    }
    this.#problems.push(...problems);
    this.#writeSections();
    this.#writeTasks();
    this.#deleteRest();
    const broken = this.#problems.sort((a, b) => a.at - b.at);
    return {
      commands: broken.length === 0 ? this.#commands : [],
      edits: this.#edits,
      problems: broken,
    };
  }

  /** What a line's number stands for: undefined for something new, as is the second line with a number. */
  #entryOf<K extends ListEntry["kind"]>(
    line: NumberedLine & { readonly kind: K },
  ): Extract<ListEntry, { kind: K }> | undefined {
    const { number, at } = line;
    if (number === null || this.#entries.length === 0) {
      return undefined;
    }
    const entry = this.#entries[number - 1];
    if (entry === undefined) {
      this.#problems.push({
        at,
        message: `Nothing in this list has the number ${String(number)}. Leave it out to add something new.`,
      });
      return undefined;
    }
    if (entry.kind !== line.kind) {
      this.#problems.push({
        at,
        message:
          entry.kind === "task"
            ? `Number ${String(number)} is a task, not a section. Leave the number out to add a section.`
            : `Number ${String(number)} is a section, so its line begins with ##.`,
      });
      return undefined;
    }
    if (this.#used.has(number)) {
      return undefined;
    }
    this.#used.add(number);
    return entry as Extract<ListEntry, { kind: K }>;
  }

  /** Read the line of a section, and find the one it is. */
  #readSection(line: PlannedSection["line"]): void {
    const known = this.#entryOf(line);
    // One that someone deleted meanwhile is made again, for the tasks that are written under it.
    const entry =
      known !== undefined && isLive(this.#context.state.section.get(known.id))
        ? known
        : undefined;
    const named =
      this.#entries.length === 0
        ? new Destinations(this.#context.state).sectionNamed(
            this.#target.projectId,
            line.name,
            null,
          )
        : undefined;
    this.#above.length = 0;
    this.#sections.push({
      line,
      entry,
      // Pasted lines go to the section that has the name already.
      id: entry?.id ?? named?.id ?? this.#context.newId(),
    });
  }

  /** The project a line names, if there is one. */
  #projectOf(name: string | null): string | undefined {
    const { state } = this.#context;
    return name === null
      ? undefined
      : new Lookup(state).projectNamed(name, this.#target.projectId)?.id;
  }

  /** Where a line at some depth goes. */
  #placeFor(
    depth: number,
    draft: TaskDraft,
    current: TaskPlace | undefined,
  ): TaskPlace {
    const parent = this.#above[depth - 1];
    if (parent !== undefined) {
      return { ...parent.place, parentId: parent.id };
    }
    const { state } = this.#context;
    const { projectId: here, sectionId: first } = this.#target;
    const projectId =
      this.#projectOf(draft.projectName) ?? current?.projectId ?? here;
    const last = this.#sections.at(-1);
    const under = last === undefined ? first : last.id;
    const unsaid = projectId === here ? under : null;
    const { sectionName } = draft;
    const sectionId =
      sectionName === null
        ? unsaid
        : (new Destinations(state).sectionNamed(projectId, sectionName, under)
            ?.id ?? unsaid);
    return { parentId: null, projectId, sectionId };
  }

  /** What a line says of its task. */
  #draftOf(text: string, depth: number): TaskDraft {
    return TaskLineParser.parse(
      text,
      rowContext(this.#context, this.#target.projectId, depth),
    );
  }

  /** Say what is wrong with the line of a task. */
  #check({ at, depth }: PlannedTask["line"], { title }: TaskDraft): void {
    if (title === "") {
      this.#problems.push({ at, message: "This task has no title." });
    }
    if (depth > MAX_TASK_DEPTH) {
      this.#problems.push({
        at,
        message: `Sub-tasks go ${String(MAX_TASK_DEPTH)} levels deep.`,
      });
    }
  }

  /** Read the line of a task, and find the one it is. */
  #readTask(line: PlannedTask["line"]): void {
    const known = this.#entryOf(line);
    const current = this.#context.state.task.get(known?.id ?? "");
    if (known !== undefined && !isLive(current) && isAsShown(line, known)) {
      // Someone deleted it meanwhile, and nothing was written about it here.
      this.#above.length = Math.min(line.depth, this.#above.length);
      return;
    }
    this.#planTask(line, isLive(current) ? known : undefined, current);
  }

  /** Plan the task of a line: the one that is there, if it has an entry, or a new one. */
  #planTask(
    line: PlannedTask["line"],
    entry: TaskEntry | undefined,
    current: Task | undefined,
  ): void {
    const draft = this.#draftOf(line.text, line.depth);
    this.#check(line, draft);
    const meant = this.#placeFor(line.depth, draft, entry?.place);
    const task = entry && current;
    // Unless what they put it in is deleted here: this line says that the task stays.
    const moved = movedMeanwhile(task, entry, meant);
    const elsewhere =
      moved === null || this.#holderGone(moved) !== null ? null : moved;
    const away = elsewhere !== null;
    const place = elsewhere ?? meant;
    const lost = this.#sectionLost(place);
    if (lost !== null) {
      this.#problems.push({
        at: line.at,
        message: `This task would go to ${lost}, which this text deletes. Write its heading again, or leave out /${lost}.`,
      });
    }
    const id = task?.id ?? this.#context.newId();
    this.#above.length = Math.min(line.depth, this.#above.length);
    this.#above.push({ id, place });
    this.#tasks.push({ line, entry, current: task, id, place, draft, away });
  }

  /** Add, rename, and order the sections. */
  #writeSections(): void {
    const { state, now } = this.#context;
    const { projectId } = this.#target;
    const planned = this.#sections.filter(
      ({ entry, id }) => entry !== undefined || !state.section.has(id),
    );
    const listed = new Set(planned.map(({ id }) => id));
    const keys = keysFor(
      planned.map(({ entry, id }) => ({
        number: entry?.number ?? null,
        order: state.section.get(id)?.order ?? null,
      })),
      lastOf(
        [...state.section.values()]
          .filter(
            (each) => each.projectId === projectId && !listed.has(each.id),
          )
          .map(({ order }) => order),
      ),
    );
    planned.forEach(({ line: { name }, entry, id }, index) => {
      const order = keys[index] ?? null;
      if (entry !== undefined) {
        this.#changeSection(entry, name, order);
        return;
      }
      const at = now.toISOString();
      const value: Section = {
        id,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        projectId,
        name,
        order: order ?? "",
        archivedAt: null,
        collapsed: false,
      };
      this.#commands.push({
        id: this.#context.newId(),
        type: "put",
        target: { kind: "section", value },
      });
      this.#edits.push({ kind: "added", name, detail: "section" });
    });
  }

  /** Rename or move a section that is there. */
  #changeSection(
    { id, name: shown }: SectionEntry,
    name: string,
    order: string | null,
  ): void {
    const isRenamed = name !== shown;
    if (!isRenamed && order === null) {
      return;
    }
    this.#commands.push(
      new EntityActions(this.#context).update({
        kind: "section",
        id,
        changes: {
          ...(isRenamed ? { name } : {}),
          ...(order === null ? {} : { order }),
        },
      }),
    );
    if (isRenamed) {
      this.#edits.push({
        kind: "changed",
        name: shown,
        detail: `section, now ${name}`,
      });
    }
    if (order !== null) {
      this.#edits.push({ kind: "moved", name, detail: "section" });
    }
  }

  /** The keys of the tasks that need one, by id. */
  #taskKeys(): Map<string, string> {
    const groups = new Map<string, PlannedTask[]>();
    for (const task of this.#tasks) {
      if (!task.away) {
        const { parentId, projectId, sectionId } = task.place;
        const key = parentId ?? `${projectId}/${sectionId ?? ""}`;
        groups.set(key, [...(groups.get(key) ?? []), task]);
      }
    }
    const planned = new Set(this.#tasks.map(({ id }) => id));
    const keys = new Map<string, string>();
    for (const group of groups.values()) {
      const [first] = group;
      const others =
        first === undefined
          ? []
          : [...this.#context.state.task.values()].filter(
              (task) =>
                isLive(task) &&
                task.completedAt === null &&
                !planned.has(task.id) &&
                samePlace(task, first.place),
            );
      const next = keysFor(
        group.map((task) => ({
          number: isWhereItWas(task) ? (task.entry?.number ?? null) : null,
          order: task.current?.order ?? null,
        })),
        lastOf(others.map(({ order }) => order)),
      );
      group.forEach(({ id }, index) => {
        const order = next[index];
        if (order !== null && order !== undefined) {
          keys.set(id, order);
        }
      });
    }
    return keys;
  }

  /** Add, change, and order the tasks. */
  #writeTasks(): void {
    const keys = this.#taskKeys();
    for (const task of this.#tasks) {
      const order = keys.get(task.id);
      if (task.entry === undefined || task.current === undefined) {
        this.#addTask(task, order ?? "");
      } else {
        this.#changeTask(task, task.entry, task.current, order);
      }
    }
  }

  /** Label names as they are known, each new one made once. */
  #labelsFor(names: readonly string[]): string[] {
    const fresh = names.filter((name) => !this.#labels.has(name.toLowerCase()));
    const ensured = new LabelNames(this.#context).ensure(fresh);
    this.#commands.push(...ensured.commands);
    for (const name of ensured.names) {
      this.#labels.set(name.toLowerCase(), name);
    }
    return [
      ...new Set(
        names.map((name) => this.#labels.get(name.toLowerCase()) ?? name),
      ),
    ];
  }

  /** What a line and its description say, as the fields of a task. */
  #fieldsOf(
    draft: TaskDraft,
    description: string,
    projectId: string,
  ): LineFields {
    return {
      title: draft.title,
      priority: draft.priority ?? 4,
      labels: this.#labelsFor(draft.labels),
      assigneeId: new Assignees(this.#context.state).find(
        projectId,
        draft.assigneeName,
      ),
      due: draft.due,
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      reminders: draft.reminders,
      uncompletable: draft.uncompletable,
      description,
    };
  }

  /** A new task's line with what the view gives it. */
  #withDefaults(draft: TaskDraft, isTop: boolean): TaskDraft {
    if (!isTop) {
      return draft;
    }
    const { state, now } = this.#context;
    const { dueToday, labels } = this.#target;
    return {
      ...draft,
      labels: [...draft.labels, ...labels],
      due:
        draft.due ??
        (dueToday
          ? {
              date: Dates.format(new ReadingContexts(state).localDate(now)),
              time: null,
              recurrence: null,
              text: "today",
            }
          : null),
    };
  }

  /** Add a task. */
  #addTask({ line, id, place, draft }: PlannedTask, order: string): void {
    const at = this.#context.now.toISOString();
    const whole = this.#withDefaults(draft, place.parentId === null);
    const value: Task = {
      id,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      ...place,
      order,
      ...this.#fieldsOf(whole, line.description, place.projectId),
      completedAt: null,
      completionCount: 0,
      collapsed: false,
    };
    this.#commands.push({
      id: this.#context.newId(),
      type: "put",
      target: { kind: "task", value },
    });
    this.#edits.push({
      kind: "added",
      name: draft.title,
      detail: place.parentId === null ? "" : "sub-task",
    });
  }

  /** Change what the text says otherwise of a task that is there. */
  #changeTask(
    task: PlannedTask,
    entry: TaskEntry,
    current: Task,
    order: string | undefined,
  ): void {
    const { id, line, place, draft } = task;
    const fields = this.#editedFields(task, entry);
    const isElsewhere = !samePlace(place, current);
    if (
      Object.keys(fields).length === 0 &&
      !isElsewhere &&
      order === undefined
    ) {
      return;
    }
    this.#commands.push(
      new EntityActions(this.#context).update({
        kind: "task",
        id,
        changes: {
          ...fields,
          ...(isElsewhere ? place : {}),
          ...(order === undefined ? {} : { order }),
        },
      }),
    );
    const names = Object.entries(FIELD_NAMES).flatMap(([field, name]) =>
      field in fields ? [name] : [],
    );
    if (names.length > 0) {
      this.#edits.push({
        kind: "changed",
        name: this.#draftOf(entry.text, entry.depth).title,
        detail: names.join(", "),
      });
    }
    // Sub-tasks go along with their task, which is said once.
    if (!isWhereItWas(task) || order !== undefined) {
      this.#edits.push({
        kind: "moved",
        name: draft.title,
        detail: isWhereItWas(task) ? "" : this.#nameOf(place, line.at),
      });
    }
  }

  /** The fields that say something else than the entry did. */
  #editedFields(
    { line, place, draft }: PlannedTask,
    entry: TaskEntry,
  ): Partial<LineFields> {
    if (line.text === entry.text && line.description === asTyped(entry)) {
      return {};
    }
    const shown = this.#draftOf(entry.text, entry.depth);
    const before = new Map<string, unknown>(
      Object.entries(this.#fieldsOf(shown, asTyped(entry), place.projectId)),
    );
    return Object.fromEntries(
      Object.entries(
        this.#fieldsOf(draft, line.description, place.projectId),
      ).filter(
        ([name, value]) =>
          JSON.stringify(value) !== JSON.stringify(before.get(name)),
      ),
    );
  }

  /** What a section is called above a line, or was before. */
  #sectionName(sectionId: string | null, at: number): string | undefined {
    const written = this.#sections.findLast(
      ({ id, line }) => id === sectionId && line.at < at,
    );
    return (
      written?.line.name ??
      this.#context.state.section.get(sectionId ?? "")?.name
    );
  }

  /** Where a task goes, in words. */
  #nameOf({ parentId, projectId, sectionId }: TaskPlace, at: number): string {
    if (parentId !== null) {
      const parent = this.#tasks.find(({ id }) => id === parentId);
      return `under ${parent?.draft.title ?? "another task"}`;
    }
    const { state } = this.#context;
    if (projectId !== this.#target.projectId) {
      return `to ${state.project.get(projectId)?.name ?? "another project"}`;
    }
    const name = this.#sectionName(sectionId, at);
    return name === undefined ? "above the sections" : `to ${name}`;
  }

  /** The section of a place, when the text deletes it. */
  #sectionLost({ parentId, sectionId }: TaskPlace): string | null {
    return parentId === null && sectionId !== null && this.#gone.has(sectionId)
      ? (this.#context.state.section.get(sectionId)?.name ?? null)
      : null;
  }

  /**
   * The task or section that takes along what is in a place when it is deleted, or null. What the
   * text keeps takes nothing along, whatever it is in now.
   */
  #holderGone(place: TaskPlace): string | null {
    const kept = new Map(this.#tasks.map((task) => [task.id, task.place]));
    const seen = new Set<string>();
    let { parentId, sectionId } = place;
    while (parentId !== null && !seen.has(parentId)) {
      if (this.#gone.has(parentId)) {
        return parentId;
      }
      seen.add(parentId);
      const next = kept.get(parentId) ?? this.#context.state.task.get(parentId);
      ({ parentId, sectionId } = next ?? { parentId: null, sectionId });
    }
    return sectionId !== null && this.#gone.has(sectionId) ? sectionId : null;
  }

  /** Trash what no line has the number of. */
  #deleteRest(): void {
    const along = this.#goingAlong();
    for (const entry of this.#entries) {
      if (!this.#gone.has(entry.id)) {
        continue;
      }
      const others = along.get(entry.id) ?? [];
      if (entry.kind === "section") {
        this.#deleteSection(entry, others);
      } else {
        this.#deleteTask(entry, others);
      }
    }
  }

  /** What the text does not show and what is deleted takes along: completed tasks, and those added since. */
  #goingAlong(): Map<string, Task[]> {
    const along = new Map<string, Task[]>();
    if (this.#gone.size === 0) {
      return along;
    }
    const shown = new Set([
      ...this.#entries.map(({ id }) => id),
      ...this.#tasks.map(({ id }) => id),
    ]);
    for (const task of this.#context.state.task.values()) {
      const holder =
        isLive(task) && !shown.has(task.id) ? this.#holderGone(task) : null;
      if (holder !== null) {
        along.set(holder, [...(along.get(holder) ?? []), task]);
      }
    }
    return along;
  }

  /** What goes along with something deleted, in words. */
  #withOthers(tasks: readonly Task[], id?: string): string[] {
    const { state } = this.#context;
    const done = tasks.filter(({ completedAt }) => completedAt !== null).length;
    const ids = [
      ...tasks.map((task) => task.id),
      ...(id === undefined ? [] : [id]),
    ];
    const comments = ids.flatMap((each) =>
      commentsOn(state, { kind: "task", id: each }),
    ).length;
    const parts = [
      ...some(tasks.length - done, "task", " added since"),
      ...some(done, "completed task"),
      ...some(comments, "comment"),
    ];
    return parts.length === 0 ? [] : [`with ${parts.join(", ")}`];
  }

  /** Trash a section, and say what goes with it. */
  #deleteSection({ id, name }: SectionEntry, others: readonly Task[]): void {
    if (!isLive(this.#context.state.section.get(id))) {
      return;
    }
    this.#commands.push(
      ...new EntityActions(this.#context).trash("section", id),
    );
    this.#edits.push({
      kind: "deleted",
      name,
      detail: ["section", ...this.#withOthers(others)].join(", "),
    });
  }

  /** Trash a task, and say what goes with it. */
  #deleteTask({ id }: TaskEntry, others: readonly Task[]): void {
    const task = this.#context.state.task.get(id);
    if (task === undefined || !isLive(task)) {
      return;
    }
    this.#edits.push({
      kind: "deleted",
      name: task.title,
      detail: this.#withOthers(others, id).join(""),
    });
    // It goes with the task or section that holds it by then, and comes back with that too.
    if (this.#holderGone(task) === null) {
      this.#commands.push(
        ...new EntityActions(this.#context).trash("task", id),
      );
    }
  }
}

/** A count with its noun, or nothing for none. */
function some(count: number, noun: string, after = ""): string[] {
  return count === 0
    ? []
    : [`${String(count)} ${noun}${count === 1 ? "" : "s"}${after}`];
}

/** An entry's description as its lines are read back. */
function asTyped({ description }: TaskEntry): string {
  return description.replaceAll("\r\n", "\n");
}

/** Whether a line says what its entry said. */
function isAsShown(line: PlannedTask["line"], entry: TaskEntry): boolean {
  return (
    line.text === entry.text &&
    line.description === asTyped(entry) &&
    line.depth === entry.depth
  );
}

/** Whether a task is written under the same task as before, or else in the same section. */
function isWhereItWas({ entry, place, away }: PlannedTask): boolean {
  return (
    entry !== undefined &&
    (away ||
      (place.parentId === null
        ? samePlace(place, entry.place)
        : place.parentId === entry.place.parentId))
  );
}

/**
 * What saving a list's text does.
 * @param entries - What was in the list when its text was opened; empty for lines to add.
 */
export function applyListText(
  context: ActionContext,
  target: ListTarget,
  entries: readonly ListEntry[],
  text: string,
): ListChange {
  return new ListPlan(context, target, entries).apply(text);
}
