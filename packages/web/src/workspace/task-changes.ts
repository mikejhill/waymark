/** @file What the text of a list changes about tasks. */

import { Dates, type Task, type TaskDraft } from "@waymark/core";
import {
  Assignees,
  EntityActions,
  LabelNames,
  ReadingContexts,
} from "@waymark/sync";

import { LineComparison, type LineFields } from "./line-comparison.ts";
import { LineOrder } from "./line-order.ts";
import type { ListPlan, PlannedTask, TaskEntry } from "./list-plan.ts";

/** Adds, changes, and orders tasks. */
export class TaskChanges {
  readonly #plan: ListPlan;
  /** The labels made on the way, by their lowercase name. */
  readonly #labels = new Map<string, string>();

  constructor(plan: ListPlan) {
    this.#plan = plan;
  }

  /** Add, change, and order the tasks. */
  write(): void {
    const keys = this.#taskKeys();
    for (const task of this.#plan.tasks) {
      const order = keys.get(task.id);
      if (task.entry === undefined || task.current === undefined) {
        this.#addTask(task, order ?? "");
      } else {
        this.#changeTask(task, task.entry, task.current, order);
      }
    }
  }

  /** The keys of the tasks that need one, by id. */
  #taskKeys(): Map<string, string> {
    const groups = new Map<string, PlannedTask[]>();
    for (const task of this.#plan.tasks) {
      if (!task.away) {
        const { parentId, projectId, sectionId } = task.place;
        const key = parentId ?? `${projectId}/${sectionId ?? ""}`;
        groups.set(key, [...(groups.get(key) ?? []), task]);
      }
    }
    const planned = new Set(this.#plan.tasks.map(({ id }) => id));
    const keys = new Map<string, string>();
    for (const group of groups.values()) {
      const [first] = group;
      const others =
        first === undefined
          ? []
          : [...this.#plan.context.state.task.values()].filter(
              (task) =>
                LineComparison.isLive(task) &&
                task.completedAt === null &&
                !planned.has(task.id) &&
                LineComparison.samePlace(task, first.place),
            );
      const next = LineOrder.keysFor(
        group.map((task) => ({
          number: LineComparison.isWhereItWas(task)
            ? (task.entry?.number ?? null)
            : null,
          order: task.current?.order ?? null,
        })),
        LineOrder.lastOf(others.map(({ order }) => order)),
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

  /** Add a task. */
  #addTask({ line, id, place, draft }: PlannedTask, order: string): void {
    const at = this.#plan.context.now.toISOString();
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
    this.#plan.commands.push({
      id: this.#plan.context.newId(),
      type: "put",
      target: { kind: "task", value },
    });
    this.#plan.edits.push({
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
    const isElsewhere = !LineComparison.samePlace(place, current);
    if (
      Object.keys(fields).length === 0 &&
      !isElsewhere &&
      order === undefined
    ) {
      return;
    }
    this.#plan.commands.push(
      new EntityActions(this.#plan.context).update({
        kind: "task",
        id,
        changes: {
          ...fields,
          ...(isElsewhere ? place : {}),
          ...(order === undefined ? {} : { order }),
        },
      }),
    );
    const names = Object.entries(LineComparison.fieldNames).flatMap(
      ([field, name]) => (field in fields ? [name] : []),
    );
    if (names.length > 0) {
      this.#plan.edits.push({
        kind: "changed",
        name: this.#plan.draftOf(entry.text, entry.depth).title,
        detail: names.join(", "),
      });
    }
    // Sub-tasks go along with their task, which is said once.
    if (!LineComparison.isWhereItWas(task) || order !== undefined) {
      this.#plan.edits.push({
        kind: "moved",
        name: draft.title,
        detail: LineComparison.isWhereItWas(task)
          ? ""
          : this.#plan.nameOf(place, line.at),
      });
    }
  }

  /** The fields that say something else than the entry did. */
  #editedFields(
    { line, place, draft }: PlannedTask,
    entry: TaskEntry,
  ): Partial<LineFields> {
    if (
      line.text === entry.text &&
      line.description === LineComparison.asTyped(entry)
    ) {
      return {};
    }
    const shown = this.#plan.draftOf(entry.text, entry.depth);
    const before = new Map<string, unknown>(
      Object.entries(
        this.#fieldsOf(shown, LineComparison.asTyped(entry), place.projectId),
      ),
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
      assigneeId: new Assignees(this.#plan.context.state).find(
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

  /** Label names as they are known, each new one made once. */
  #labelsFor(names: readonly string[]): string[] {
    const fresh = names.filter((name) => !this.#labels.has(name.toLowerCase()));
    const ensured = new LabelNames(this.#plan.context).ensure(fresh);
    this.#plan.commands.push(...ensured.commands);
    for (const name of ensured.names) {
      this.#labels.set(name.toLowerCase(), name);
    }
    return [
      ...new Set(
        names.map((name) => this.#labels.get(name.toLowerCase()) ?? name),
      ),
    ];
  }

  /** A new task's line with what the view gives it. */
  #withDefaults(draft: TaskDraft, isTop: boolean): TaskDraft {
    if (!isTop) {
      return draft;
    }
    const { state, now } = this.#plan.context;
    const { due, labels } = this.#plan.target;
    return {
      ...draft,
      labels: [...draft.labels, ...labels],
      due:
        draft.due ??
        (due === "today"
          ? {
              date: Dates.format(new ReadingContexts(state).localDate(now)),
              time: null,
              recurrence: null,
              text: "today",
            }
          : due),
    };
  }
}
