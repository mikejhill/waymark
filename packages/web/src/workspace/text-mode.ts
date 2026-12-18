/**
 * @file Text mode: a list as plain text, one task line per row, and back. Indentation makes
 * sub-tasks and a line ending in a colon is a section, so a whole list can be written, pasted,
 * or rearranged as text (P8). Saving compares the text with what was shown and changes only
 * the lines that differ, as one undoable step.
 */

import {
  compareKeys,
  formatIsoDate,
  formatTaskLine,
  keyBetween,
  parseTaskLine,
  type Section,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import {
  ensureLabels,
  trash,
  updateCommand,
  type ActionContext,
} from "./actions.js";
import { assigneeIn, assigneeName } from "./people.js";
import { lineContextFor, localDate } from "./context.js";
import type { ResolvedView } from "./views.js";

/** One parsed row of list text. */
export type ListLine =
  | { readonly kind: "task"; readonly depth: number; readonly text: string }
  | { readonly kind: "section"; readonly name: string };

/** A row of a list as shown in text mode, with the task or section it stands for. */
export interface ListEntry {
  readonly line: string;
  readonly taskId: string | null;
  readonly sectionId: string | null;
}

/** Where new rows go and what they start with. */
export interface ListTarget {
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly dueToday: boolean;
  readonly labels: readonly string[];
}

const SECTION = /^(\S.*):\s*$/;
const BULLET = /^(?:[-+] |\[[ xX]\] )/;

/** Leading indentation in levels: a tab or two spaces is one level. */
function indentOf(raw: string): number {
  const lead = /^[\t ]*/.exec(raw)?.[0] ?? "";
  const tabs = lead.length - lead.replaceAll("\t", "").length;
  return Math.floor((lead.length + tabs) / 2);
}

/** Parse list text into rows; blank lines are skipped and indentation never jumps a level. */
export function parseListText(text: string): ListLine[] {
  const lines: ListLine[] = [];
  let depth = -1;
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed === "") {
      continue;
    }
    const section = SECTION.exec(raw);
    if (section !== null) {
      lines.push({ kind: "section", name: (section[1] ?? "").trim() });
      depth = -1;
      continue;
    }
    depth = Math.min(indentOf(raw), depth + 1);
    lines.push({
      kind: "task",
      depth,
      text: trimmed.replace(BULLET, "").trim(),
    });
  }
  return lines;
}

/** A row written back as text. */
export function lineText(line: ListLine): string {
  return line.kind === "section"
    ? `${line.name}:`
    : `${"  ".repeat(line.depth)}${line.text}`;
}

/** A task as a text-mode row: its line without the project and section, which the list implies. */
function taskRow(
  task: Task,
  depth: number,
  state: WorkspaceState,
  context: ReturnType<typeof lineContextFor>,
): string {
  const line = formatTaskLine(
    {
      title: task.title,
      priority: task.priority,
      projectName: null,
      sectionName: null,
      labels: task.labels,
      assigneeName: assigneeName(state, task),
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders ?? [],
      uncompletable: task.uncompletable,
    },
    context,
  );
  return `${"  ".repeat(depth)}${line}`;
}

/** The rows of a project view, in the order shown. */
export function listEntries(
  view: ResolvedView,
  context: ActionContext,
): ListEntry[] {
  const lineContext = lineContextFor(
    context.state,
    context.now,
    [],
    view.defaults.projectId,
  );
  return view.groups.flatMap((group) => [
    ...(group.sectionId === null
      ? []
      : [
          {
            line: `${group.title ?? ""}:`,
            taskId: null,
            sectionId: group.sectionId,
          },
        ]),
    ...group.nodes.map((node) => ({
      line: taskRow(node.task, node.depth, context.state, lineContext),
      taskId: node.task.id,
      sectionId: null,
    })),
  ]);
}

/** How each new row relates to the rows shown before. */
type Match =
  | { readonly kind: "kept"; readonly from: number }
  | { readonly kind: "edited"; readonly from: number }
  | { readonly kind: "added" };

/** Longest common subsequence table of two line lists. */
function lcsTable(a: readonly string[], b: readonly string[]): number[][] {
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i] ?? [];
      row[j] =
        a[i] === b[j]
          ? (table[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(table[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return table;
}

/** Whether two rows are the same kind (both sections or both tasks). */
function sameKind(a: string, b: string): boolean {
  return SECTION.test(a) === SECTION.test(b);
}

/** Pair removed rows with added rows that `fits` accepts, first come first served. */
function pairWhere(
  removed: number[],
  added: number[],
  matches: Match[],
  fits: (from: number, to: number) => boolean,
): number[] {
  const unpaired: number[] = [];
  for (const from of removed) {
    const index = added.findIndex((to) => fits(from, to));
    const to = added[index];
    if (to === undefined) {
      unpaired.push(from);
      continue;
    }
    matches[to] = { kind: "edited", from };
    added.splice(index, 1);
  }
  return unpaired;
}

/**
 * Pair the removed and added rows of one changed stretch as edits: first rows that only
 * moved in or out a level, then the rest in order.
 */
function pairHunk(
  removed: number[],
  added: number[],
  before: readonly string[],
  after: readonly string[],
  matches: Match[],
): number[] {
  const reindented = pairWhere(
    removed,
    added,
    matches,
    (from, to) => before[from]?.trim() === after[to]?.trim(),
  );
  const unpaired = pairWhere(reindented, added, matches, (from, to) =>
    sameKind(before[from] ?? "", after[to] ?? ""),
  );
  removed.length = 0;
  added.length = 0;
  return unpaired;
}

/** Whether the diff walk should drop the row shown before rather than take the new row. */
function dropsBefore(
  table: readonly (readonly number[])[],
  i: number,
  j: number,
  sizes: { readonly before: number; readonly after: number },
): boolean {
  if (j >= sizes.after) {
    return true;
  }
  return (
    i < sizes.before && (table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)
  );
}

/** Match each new row to a row shown before, and list the rows that are gone. */
export function matchLines(
  before: readonly string[],
  after: readonly string[],
): { matches: Match[]; removed: number[] } {
  const table = lcsTable(before, after);
  const sizes = { before: before.length, after: after.length };
  const matches: Match[] = after.map(() => ({ kind: "added" }));
  const removed: number[] = [];
  const hunk = { removed: [] as number[], added: [] as number[] };
  const flush = (): void => {
    removed.push(...pairHunk(hunk.removed, hunk.added, before, after, matches));
  };
  let i = 0;
  let j = 0;
  while (i < sizes.before || j < sizes.after) {
    if (i < sizes.before && j < sizes.after && before[i] === after[j]) {
      flush();
      matches[j] = { kind: "kept", from: i };
      i++;
      j++;
    } else if (dropsBefore(table, i, j, sizes)) {
      hunk.removed.push(i++);
    } else {
      hunk.added.push(j++);
    }
  }
  flush();
  return { matches, removed };
}

/** Working state while turning rows into commands. */
interface Build {
  readonly context: ActionContext;
  readonly target: ListTarget;
  readonly commands: Command[];
  /** The task id at each depth above the current row. */
  readonly parents: string[];
  /** The project each placed task ends up in. */
  readonly projectOf: Map<string, string>;
  /** The last order key used under each parent and section. */
  readonly lastKey: Map<string, string>;
  /** Tasks the text was shown with; other open tasks keep their place before new rows. */
  readonly shown: ReadonlySet<string>;
  /** Labels this pass has already made sure exist, by lowercase name. */
  readonly labels: Map<string, string>;
  sectionId: string | null;
}

/** A section row: keep, rename, reuse by name, or create the section. */
function placeSection(
  build: Build,
  name: string,
  match: Match,
  entries: readonly ListEntry[],
): void {
  const { context, target } = build;
  const shown =
    match.kind === "added" ? undefined : entries[match.from]?.sectionId;
  if (shown !== undefined && shown !== null) {
    build.sectionId = shown;
    if (match.kind === "edited") {
      build.commands.push(
        updateCommand(context, {
          kind: "section",
          id: shown,
          changes: { name },
        }),
      );
    }
    return;
  }
  const existing = [...context.state.section.values()].find(
    (section) =>
      section.deletedAt === null &&
      section.projectId === target.projectId &&
      section.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing !== undefined) {
    build.sectionId = existing.id;
    return;
  }
  const at = context.now.toISOString();
  const section: Section = {
    id: context.newId(),
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    projectId: target.projectId,
    name,
    order: keyBetween(
      build.lastKey.get("sections") ?? lastSectionKey(build),
      null,
    ),
    archivedAt: null,
    collapsed: false,
  };
  build.lastKey.set("sections", section.order);
  build.sectionId = section.id;
  build.commands.push({
    id: context.newId(),
    type: "put",
    target: { kind: "section", value: section },
  });
}

/** The highest order key among the project's sections. */
function lastSectionKey(build: Build): string | null {
  const keys = [...build.context.state.section.values()]
    .filter((section) => section.projectId === build.target.projectId)
    .map((section) => section.order)
    .sort();
  return keys.at(-1) ?? null;
}

/** A placement: parent, project, and section. */
interface Place {
  readonly parentId: string | null;
  readonly projectId: string;
  readonly sectionId: string | null;
}

/** The live project a line names with `#`, if any. */
function namedProject(
  build: Build,
  draft: TaskDraft | null,
): string | undefined {
  const name = draft?.projectName?.toLowerCase();
  if (name === undefined) {
    return undefined;
  }
  return [...build.context.state.project.values()].find(
    (project) =>
      project.deletedAt === null && project.name.toLowerCase() === name,
  )?.id;
}

/** Where a task row goes: under the row above it at a lower depth, or at the top level. */
function placementOf(
  build: Build,
  depth: number,
  draft: TaskDraft | null,
  current: Task | undefined,
): Place {
  const parentId = depth === 0 ? null : (build.parents[depth - 1] ?? null);
  if (parentId !== null) {
    const projectId = build.projectOf.get(parentId) ?? build.target.projectId;
    return { parentId, projectId, sectionId: build.sectionId };
  }
  const projectId =
    namedProject(build, draft) ?? current?.projectId ?? build.target.projectId;
  return {
    parentId: null,
    projectId,
    sectionId: projectId === build.target.projectId ? build.sectionId : null,
  };
}

/** Whether a task sits in a place. */
function samePlace(task: Task, place: Place): boolean {
  return (
    task.projectId === place.projectId &&
    task.parentId === place.parentId &&
    task.sectionId === place.sectionId
  );
}

/** The highest order key among open tasks in a place that the text did not show. */
function keyOfUnshown(build: Build, place: Place): string | null {
  const orders = [...build.context.state.task.values()]
    .filter(
      (task) =>
        task.deletedAt === null &&
        task.completedAt === null &&
        !build.shown.has(task.id) &&
        samePlace(task, place),
    )
    .map((task) => task.order)
    .sort(compareKeys);
  return orders.at(-1) ?? null;
}

/** The next order key in a place, keeping the task's own key when it still fits. */
function orderFor(build: Build, place: Place, own: string | undefined): string {
  const group = `${place.parentId ?? ""}|${place.sectionId ?? ""}|${place.projectId}`;
  const last = build.lastKey.has(group)
    ? (build.lastKey.get(group) ?? null)
    : keyOfUnshown(build, place);
  const key =
    own !== undefined && (last === null || own > last)
      ? own
      : keyBetween(last, null);
  build.lastKey.set(group, key);
  return key;
}

/** Canonical label names, creating each new label once per pass. */
function labelsFor(build: Build, names: readonly string[]): string[] {
  const fresh = names.filter((name) => !build.labels.has(name.toLowerCase()));
  const ensured = ensureLabels(build.context, fresh);
  build.commands.push(...ensured.commands);
  for (const name of ensured.names) {
    build.labels.set(name.toLowerCase(), name);
  }
  return [
    ...new Set(
      names.map((name) => build.labels.get(name.toLowerCase()) ?? name),
    ),
  ];
}

/** The fields a task line sets. */
function lineFields(
  build: Build,
  draft: TaskDraft,
  projectId: string,
  isNew: boolean,
): Pick<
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
> {
  const { context, target } = build;
  const labels = labelsFor(build, [
    ...draft.labels,
    ...(isNew ? target.labels : []),
  ]);
  const today =
    isNew && target.dueToday && draft.due === null
      ? {
          date: formatIsoDate(localDate(context.now)),
          time: null,
          recurrence: null,
          text: "today",
        }
      : draft.due;
  return {
    title: draft.title,
    priority: draft.priority ?? 4,
    labels,
    assigneeId: assigneeIn(context.state, projectId, draft.assigneeName),
    due: today,
    deadline: draft.deadline,
    durationMinutes: draft.durationMinutes,
    reminders: draft.reminders,
    uncompletable: draft.uncompletable,
  };
}

/** Whether a kept task's placement changed. */
function moved(
  task: Task,
  place: {
    parentId: string | null;
    projectId: string;
    sectionId: string | null;
  },
  order: string,
): boolean {
  return (
    task.parentId !== place.parentId ||
    task.projectId !== place.projectId ||
    task.sectionId !== place.sectionId ||
    task.order !== order
  );
}

/** The task a matched row stood for, if it still exists. */
function shownTask(
  build: Build,
  match: Match,
  entries: readonly ListEntry[],
): Task | undefined {
  if (match.kind === "added") {
    return undefined;
  }
  const taskId = entries[match.from]?.taskId;
  return taskId === null || taskId === undefined
    ? undefined
    : build.context.state.task.get(taskId);
}

/** Commands for an existing task: its edited fields, its new place, or nothing. */
function changeTask(
  build: Build,
  current: Task,
  draft: TaskDraft | null,
  place: Place,
  order: string,
): void {
  if (draft === null && !moved(current, place, order)) {
    return;
  }
  const fields =
    draft === null ? {} : lineFields(build, draft, place.projectId, false);
  build.commands.push(
    updateCommand(build.context, {
      kind: "task",
      id: current.id,
      changes: { ...fields, ...place, order },
    }),
  );
}

/** A task row: keep it in place, edit it, or create it. */
function placeTask(
  build: Build,
  line: { readonly depth: number; readonly text: string },
  match: Match,
  entries: readonly ListEntry[],
): void {
  const { context } = build;
  const current = shownTask(build, match, entries);
  const draft =
    match.kind === "kept" && current !== undefined
      ? null
      : parseTaskLine(
          line.text,
          lineContextFor(
            context.state,
            context.now,
            [],
            build.target.projectId,
          ),
        );
  const place = placementOf(build, line.depth, draft, current);
  const order = orderFor(build, place, current?.order);
  const id = current?.id ?? context.newId();
  build.parents.length = line.depth;
  build.parents.push(id);
  build.projectOf.set(id, place.projectId);
  if (current !== undefined) {
    changeTask(build, current, draft, place, order);
  } else if (draft !== null) {
    build.commands.push(newTask(build, id, place, order, draft));
  }
}

/** The put command for a task row that is new. */
function newTask(
  build: Build,
  id: string,
  place: Place,
  order: string,
  draft: TaskDraft,
): Command {
  const at = build.context.now.toISOString();
  const fields = lineFields(
    build,
    draft,
    place.projectId,
    place.parentId === null,
  );
  const task: Task = {
    id,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    description: "",
    ...place,
    order,
    ...fields,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
  };
  return {
    id: build.context.newId(),
    type: "put",
    target: { kind: "task", value: task },
  };
}

/** The result of applying list text. */
export interface ListChange {
  readonly commands: Command[];
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
}

/** Commands that turn the rows shown into the rows written. */
export function applyListText(
  context: ActionContext,
  target: ListTarget,
  entries: readonly ListEntry[],
  text: string,
): ListChange {
  const lines = parseListText(text).filter(
    (line) => line.kind === "section" || line.text !== "",
  );
  const after = lines.map(lineText);
  const before = entries.map((entry) => entry.line);
  const { matches, removed } = matchLines(before, after);
  const build: Build = {
    context,
    target,
    commands: [],
    parents: [],
    projectOf: new Map(),
    lastKey: new Map(),
    labels: new Map(),
    shown: new Set(entries.flatMap((entry) => entry.taskId ?? [])),
    sectionId: target.sectionId,
  };
  lines.forEach((line, index) => {
    const match = matches[index] ?? { kind: "added" };
    if (line.kind === "section") {
      placeSection(build, line.name, match, entries);
    } else {
      placeTask(build, line, match, entries);
    }
  });
  const gone = removed.flatMap((index) => {
    const taskId = entries[index]?.taskId ?? null;
    return taskId === null ? [] : trash(context, "task", taskId);
  });
  return {
    commands: [...build.commands, ...gone],
    added: matches.filter((match) => match.kind === "added").length,
    changed: matches.filter((match) => match.kind === "edited").length,
    removed: gone.length,
  };
}
