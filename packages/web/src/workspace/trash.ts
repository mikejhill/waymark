/** @file What is in the trash: each thing that was deleted, with what went along with it (P4). */

import { InlineText, OrderKeys, type Comment, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { People } from "./people.ts";

/** A kind the Trash lists besides tasks. */
export type ThingKind = keyof typeof TrashContents.things;

/** Something in the workspace, by kind and id. */
interface Ref {
  readonly kind: ThingKind | "task";
  readonly id: string;
}

/** Something deleted that is not a task. */
export interface TrashedThing {
  readonly kind: ThingKind;
  readonly id: string;
  /** What its kind is called, such as "Filter". */
  readonly noun: string;
  readonly name: string;
  /** The name of the task, project, or team it was in, or null. */
  readonly place: string | null;
  readonly deletedAt: string;
  /** The tasks that went to the trash with it. */
  readonly tasks: readonly Task[];
  /** Whether another label has its name now, so that it cannot come back. */
  readonly nameTaken: boolean;
  readonly restorable: boolean;
}

/** A deleted task, below the parent it was deleted with. */
interface TrashedTask {
  readonly task: Task;
  readonly depth: number;
}

/** Everything in the trash, newest first. */
export interface Trash {
  readonly things: readonly TrashedThing[];
  readonly tasks: readonly TrashedTask[];
}

/** What is in the trash, and what can come back. */
export class TrashContents {
  /** The kinds the Trash lists besides tasks, by what they are called. */
  static readonly things = {
    team: "Team",
    project: "Project",
    section: "Section",
    folder: "Folder",
    label: "Label",
    view: "Filter",
    template: "Template",
    comment: "Comment",
  } as const;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the keys written right above
  static readonly #kinds = Object.keys(TrashContents.things) as ThingKind[];
  /** What directly holds a thing of each kind, the widest first. */
  static readonly #holders: Readonly<
    Record<Ref["kind"], (state: WorkspaceState, id: string) => Ref[]>
  > = {
    team: () => [],
    folder: (state, id) => TrashContents.#teamOf(state.folder.get(id)),
    label: (state, id) => TrashContents.#teamOf(state.label.get(id)),
    view: (state, id) => TrashContents.#teamOf(state.view.get(id)),
    template: (state, id) => TrashContents.#teamOf(state.template.get(id)),
    project: (state, id) => {
      const project = state.project.get(id);
      return [
        ...TrashContents.#teamOf(project),
        ...TrashContents.#refs(["project", project?.parentId]),
      ];
    },
    section: (state, id) =>
      TrashContents.#refs(["project", state.section.get(id)?.projectId]),
    task: (state, id) => {
      const task = state.task.get(id);
      return TrashContents.#refs(
        ["project", task?.projectId],
        ["section", task?.sectionId],
        ["task", task?.parentId],
      );
    },
    comment: (state, id) => {
      const comment = state.comment.get(id);
      return TrashContents.#refs(
        ["project", comment?.projectId],
        ["task", comment?.taskId],
      );
    },
  };

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Whether the user's role lets them bring something back, with the project it needs to be in. */
  mayRestore(ref: Ref): boolean {
    if (ref.kind === "comment") {
      return this.#mayRestoreComment(this.#state.comment.get(ref.id));
    }
    const [holder] = this.#holdersOf(ref);
    const ends = ref.kind === "team" || ref.kind === "project";
    if (holder === undefined || (ends && holder.kind !== "team")) {
      return !ends || new People(this.#state).isOwner(ref.id);
    }
    return (
      new People(this.#state).mayEdit(holder.id) &&
      (this.#deletedAt(holder) === null || this.mayRestore(holder))
    );
  }

  /** List the trash. What went there as part of something wider is under that, as it comes back with it. */
  all(): Trash {
    const { alone, held } = this.#sortTasks();
    const below = (task: Task, depth: number): TrashedTask[] => [
      { task, depth },
      ...[...(held.get(`task:${task.id}`) ?? [])]
        .sort((a, b) => OrderKeys.compare(a.order, b.order))
        .flatMap((child) => below(child, depth + 1)),
    ];
    const things = TrashContents.#kinds.flatMap((kind) => this.#thingsOf(kind));
    return {
      things: things
        .sort((a, b) => TrashContents.#latestFirst(a, b))
        .map((thing) => ({
          ...thing,
          tasks: held.get(`${thing.kind}:${thing.id}`) ?? [],
        })),
      tasks: [...alone]
        .sort((a, b) => TrashContents.#latestFirst(a, b))
        .flatMap((task) => below(task, 0)),
    };
  }

  /** A reference, when there is an id. */
  static #refs(
    ...pairs: readonly (readonly [Ref["kind"], string | null | undefined])[]
  ): Ref[] {
    return pairs.flatMap(([kind, id]) =>
      id === null || id === undefined ? [] : [{ kind, id }],
    );
  }

  /** The team of something that is directly in one. */
  static #teamOf(
    entity: { readonly teamId?: string | null | undefined } | undefined,
  ): Ref[] {
    return TrashContents.#refs(["team", entity?.teamId]);
  }

  /** What directly holds something, the widest first. */
  #holdersOf({ kind, id }: Ref): Ref[] {
    return TrashContents.#holders[kind](this.#state, id);
  }

  /** When something went to the trash; null when it is not there. */
  #deletedAt({ kind, id }: Ref): string | null {
    return this.#state[kind].get(id)?.deletedAt ?? null;
  }

  /** The widest thing that went to the trash together with something, and brings it back; null when it went by itself. */
  #wentWith(ref: Ref, at: string): Ref | null {
    for (const holder of this.#holdersOf(ref)) {
      const wider = this.#wentWith(holder, at);
      if (wider !== null) {
        return wider;
      }
      if (this.#deletedAt(holder) === at) {
        return holder;
      }
    }
    return null;
  }

  /**
   * Whether something would still be out of sight once restored: what is in a team, or said about
   * a task or project, comes back after that does.
   */
  #waits(ref: Ref): boolean {
    return this.#holdersOf(ref).some(
      (holder) =>
        ((holder.kind === "team" || ref.kind === "comment") &&
          this.#deletedAt(holder) !== null) ||
        this.#waits(holder),
    );
  }

  /** What a comment is called: its first line, or the file it holds. */
  static #commentName(comment: Comment | undefined): string {
    const line = comment?.body.trim().split("\n")[0] ?? "";
    return line === "" ? (comment?.attachments[0]?.name ?? "") : line;
  }

  /** What something is called. */
  #nameOf({ kind, id }: Ref): string {
    if (kind === "task") {
      return InlineText.plain(this.#state.task.get(id)?.title ?? "");
    }
    return kind === "comment"
      ? TrashContents.#commentName(this.#state.comment.get(id))
      : (this.#state[kind].get(id)?.name ?? "");
  }

  /** Whether the user may bring back a comment: their own, or any in a project they own. */
  #mayRestoreComment(comment: Comment | undefined): boolean {
    const task = this.#state.task.get(comment?.taskId ?? "");
    const projectId = comment?.projectId ?? task?.projectId ?? "";
    return (
      new People(this.#state).isOwner(projectId) ||
      (comment?.authorId === this.#state.userId &&
        new People(this.#state).mayComment(projectId))
    );
  }

  /** Whether a label's name was given to another one since it was deleted. */
  #nameTaken({ kind, id }: Ref): boolean {
    const label = kind === "label" ? this.#state.label.get(id) : undefined;
    return (
      label !== undefined &&
      [...this.#state.label.values()].some(
        (other) =>
          other.deletedAt === null &&
          (other.teamId ?? null) === (label.teamId ?? null) &&
          other.name.toLowerCase() === label.name.toLowerCase(),
      )
    );
  }

  /** Tasks by what they went to the trash with, and those that went by themselves. */
  #sortTasks(): {
    readonly alone: readonly Task[];
    readonly held: ReadonlyMap<string, readonly Task[]>;
  } {
    const alone: Task[] = [];
    const held = new Map<string, Task[]>();
    for (const task of this.#state.task.values()) {
      if (task.deletedAt === null) {
        continue;
      }
      const ref = { kind: "task", id: task.id } as const;
      const holder = this.#wentWith(ref, task.deletedAt);
      if (holder === null) {
        if (!this.#waits(ref)) {
          alone.push(task);
        }
        continue;
      }
      // Sub-tasks go below their own parent, the others in one list of what they were in.
      const key = `${holder.kind}:${
        holder.kind === "task" ? (task.parentId ?? "") : holder.id
      }`;
      const list = held.get(key);
      if (list === undefined) {
        held.set(key, [task]);
      } else {
        list.push(task);
      }
    }
    return { alone, held };
  }

  /** Compare what was deleted, the latest first. */
  static #latestFirst(
    a: { readonly deletedAt: string | null },
    b: { readonly deletedAt: string | null },
  ): number {
    return OrderKeys.compare(b.deletedAt ?? "", a.deletedAt ?? "");
  }

  /** The things of a kind that went to the trash by themselves, without their tasks. */
  #thingsOf(kind: ThingKind): Omit<TrashedThing, "tasks">[] {
    const things: Omit<TrashedThing, "tasks">[] = [];
    for (const { id, deletedAt: at } of this.#state[kind].values()) {
      const ref = { kind, id };
      if (
        at !== null &&
        this.#wentWith(ref, at) === null &&
        !this.#waits(ref)
      ) {
        const holder = this.#holdersOf(ref).at(-1);
        const taken = this.#nameTaken(ref);
        things.push({
          ...ref,
          noun: TrashContents.things[kind],
          name: this.#nameOf(ref),
          place: holder === undefined ? null : this.#nameOf(holder),
          deletedAt: at,
          nameTaken: taken,
          restorable: !taken && this.mayRestore(ref),
        });
      }
    }
    return things;
  }
}
