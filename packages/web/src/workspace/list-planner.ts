/** @file Reads the text of a list into a plan. */

import type { Task, TaskDraft } from "@waymark/core";
import { Destinations, Lookup, MAX_TASK_DEPTH } from "@waymark/sync";

import { LineComparison } from "./line-comparison.ts";
import type { ListEntry, TaskPlace } from "./list-entries.ts";
import type { NumberedLine } from "./list-lines.ts";
import type {
  ListPlan,
  PlannedSection,
  PlannedTask,
  TaskEntry,
} from "./list-plan.ts";

/** Reads each line, and finds what it stands for. */
export class ListPlanner {
  readonly #plan: ListPlan;
  /** The numbers that a line has. */
  readonly #used = new Set<number>();
  /** The task at each depth above the line being read, and where it goes. */
  readonly #above: { readonly id: string; readonly place: TaskPlace }[] = [];

  constructor(plan: ListPlan) {
    this.#plan = plan;
  }

  /** What a line's number stands for: undefined for something new, as is the second line with a number. */
  #entryOf<K extends ListEntry["kind"]>(
    line: NumberedLine & { readonly kind: K },
  ): Extract<ListEntry, { kind: K }> | undefined {
    const { number, at } = line;
    if (number === null || this.#plan.entries.length === 0) {
      return undefined;
    }
    const entry = this.#plan.entries[number - 1];
    if (entry === undefined) {
      this.#plan.problems.push({
        at,
        message: `Nothing in this list has the number ${String(number)}. Leave it out to add something new.`,
      });
      return undefined;
    }
    if (entry.kind !== line.kind) {
      this.#plan.problems.push({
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
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the kinds were compared above
    return entry as Extract<ListEntry, { kind: K }>;
  }

  /** Read the line of a section, and find the one it is. */
  readSection(line: PlannedSection["line"]): void {
    const known = this.#entryOf(line);
    // One that someone deleted meanwhile is made again, for the tasks that are written under it.
    const entry =
      known !== undefined &&
      LineComparison.isLive(this.#plan.context.state.section.get(known.id))
        ? known
        : undefined;
    const named =
      this.#plan.entries.length === 0
        ? new Destinations(this.#plan.context.state).sectionNamed(
            this.#plan.target.projectId,
            line.name,
            null,
          )
        : undefined;
    this.#above.length = 0;
    this.#plan.sections.push({
      line,
      entry,
      // Pasted lines go to the section that has the name already.
      id: entry?.id ?? named?.id ?? this.#plan.context.newId(),
    });
  }

  /** The project a line names, if there is one. */
  #projectOf(name: string | null): string | undefined {
    const { state } = this.#plan.context;
    return name === null
      ? undefined
      : new Lookup(state).projectNamed(name, this.#plan.target.projectId)?.id;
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
    const { state } = this.#plan.context;
    const { projectId: here, sectionId: first } = this.#plan.target;
    const projectId =
      this.#projectOf(draft.projectName) ?? current?.projectId ?? here;
    const last = this.#plan.sections.at(-1);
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

  /** Say what is wrong with the line of a task. */
  #check({ at, depth }: PlannedTask["line"], { title }: TaskDraft): void {
    if (title === "") {
      this.#plan.problems.push({ at, message: "This task has no title." });
    }
    if (depth > MAX_TASK_DEPTH) {
      this.#plan.problems.push({
        at,
        message: `Sub-tasks go ${String(MAX_TASK_DEPTH)} levels deep.`,
      });
    }
  }

  /** Read the line of a task, and find the one it is. */
  readTask(line: PlannedTask["line"]): void {
    const known = this.#entryOf(line);
    const current = this.#plan.context.state.task.get(known?.id ?? "");
    if (
      known !== undefined &&
      !LineComparison.isLive(current) &&
      LineComparison.isAsShown(line, known)
    ) {
      // Someone deleted it meanwhile, and nothing was written about it here.
      this.#above.length = Math.min(line.depth, this.#above.length);
      return;
    }
    this.#planTask(
      line,
      LineComparison.isLive(current) ? known : undefined,
      current,
    );
  }

  /** Plan the task of a line: the one that is there, if it has an entry, or a new one. */
  #planTask(
    line: PlannedTask["line"],
    entry: TaskEntry | undefined,
    current: Task | undefined,
  ): void {
    const draft = this.#plan.draftOf(line.text, line.depth);
    this.#check(line, draft);
    const meant = this.#placeFor(line.depth, draft, entry?.place);
    const task = entry === undefined ? undefined : current;
    // Unless what they put it in is deleted here: this line says that the task stays.
    const moved = LineComparison.movedMeanwhile(task, entry, meant);
    const elsewhere =
      moved === null || this.#plan.holderGone(moved) !== null ? null : moved;
    const away = elsewhere !== null;
    const place = elsewhere ?? meant;
    const lost = this.#plan.sectionLost(place);
    if (lost !== null) {
      this.#plan.problems.push({
        at: line.at,
        message: `This task would go to ${lost}, which this text deletes. Write its heading again, or leave out /${lost}.`,
      });
    }
    const id = task?.id ?? this.#plan.context.newId();
    this.#above.length = Math.min(line.depth, this.#above.length);
    this.#above.push({ id, place });
    this.#plan.tasks.push({
      line,
      entry,
      current: task,
      id,
      place,
      draft,
      away,
    });
  }
}
