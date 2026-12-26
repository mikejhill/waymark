/** @file What is in the trash: each thing that was deleted, with what went along with it (P4). */

import { OrderKeys, type Comment, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { isOwner, mayComment, mayEdit } from "./people.ts";

/** The kinds the Trash lists besides tasks, by what they are called. */
const THINGS = {
  team: "Team",
  project: "Project",
  section: "Section",
  folder: "Folder",
  label: "Label",
  view: "Filter",
  template: "Template",
  comment: "Comment",
} as const;

/** A kind the Trash lists besides tasks. */
export type ThingKind = keyof typeof THINGS;

const KINDS = Object.keys(THINGS) as ThingKind[];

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

/** A reference, when there is an id. */
function refs(
  ...pairs: readonly (readonly [Ref["kind"], string | null | undefined])[]
): Ref[] {
  return pairs.flatMap(([kind, id]) =>
    id === null || id === undefined ? [] : [{ kind, id }],
  );
}

/** The team of something that is directly in one. */
function teamOf(
  entity: { readonly teamId?: string | null | undefined } | undefined,
): Ref[] {
  return refs(["team", entity?.teamId]);
}

/** What directly holds a thing of each kind, the widest first. */
const HOLDERS: Readonly<
  Record<Ref["kind"], (state: WorkspaceState, id: string) => Ref[]>
> = {
  team: () => [],
  folder: (state, id) => teamOf(state.folder.get(id)),
  label: (state, id) => teamOf(state.label.get(id)),
  view: (state, id) => teamOf(state.view.get(id)),
  template: (state, id) => teamOf(state.template.get(id)),
  project: (state, id) => {
    const project = state.project.get(id);
    return [...teamOf(project), ...refs(["project", project?.parentId])];
  },
  section: (state, id) => refs(["project", state.section.get(id)?.projectId]),
  task: (state, id) => {
    const task = state.task.get(id);
    return refs(
      ["project", task?.projectId],
      ["section", task?.sectionId],
      ["task", task?.parentId],
    );
  },
  comment: (state, id) => {
    const comment = state.comment.get(id);
    return refs(["project", comment?.projectId], ["task", comment?.taskId]);
  },
};

/** What directly holds something, the widest first. */
function holdersOf(state: WorkspaceState, { kind, id }: Ref): Ref[] {
  return HOLDERS[kind](state, id);
}

/** When something went to the trash; null when it is not there. */
function deletedAt(state: WorkspaceState, { kind, id }: Ref): string | null {
  return state[kind].get(id)?.deletedAt ?? null;
}

/** The widest thing that went to the trash together with something, and brings it back; null when it went by itself. */
function wentWith(state: WorkspaceState, ref: Ref, at: string): Ref | null {
  for (const holder of holdersOf(state, ref)) {
    const wider = wentWith(state, holder, at);
    if (wider !== null) {
      return wider;
    }
    if (deletedAt(state, holder) === at) {
      return holder;
    }
  }
  return null;
}

/**
 * Whether something would still be out of sight once restored: what is in a team, or said about
 * a task or project, comes back after that does.
 */
function waits(state: WorkspaceState, ref: Ref): boolean {
  return holdersOf(state, ref).some(
    (holder) =>
      ((holder.kind === "team" || ref.kind === "comment") &&
        deletedAt(state, holder) !== null) ||
      waits(state, holder),
  );
}

/** What a comment is called: its first line, or the file it holds. */
function commentName(comment: Comment | undefined): string {
  const line = comment?.body.trim().split("\n")[0] ?? "";
  return line === "" ? (comment?.attachments[0]?.name ?? "") : line;
}

/** What something is called. */
function nameOf(state: WorkspaceState, { kind, id }: Ref): string {
  if (kind === "task") {
    return state.task.get(id)?.title ?? "";
  }
  return kind === "comment"
    ? commentName(state.comment.get(id))
    : (state[kind].get(id)?.name ?? "");
}

/** Whether the user may bring back a comment: their own, or any in a project they own. */
function mayRestoreComment(
  state: WorkspaceState,
  comment: Comment | undefined,
): boolean {
  const task = state.task.get(comment?.taskId ?? "");
  const projectId = comment?.projectId ?? task?.projectId ?? "";
  return (
    isOwner(state, projectId) ||
    (comment?.authorId === state.userId && mayComment(state, projectId))
  );
}

/** Whether the user's role lets them bring something back, with the project it needs to be in. */
export function mayRestore(state: WorkspaceState, ref: Ref): boolean {
  if (ref.kind === "comment") {
    return mayRestoreComment(state, state.comment.get(ref.id));
  }
  const [holder] = holdersOf(state, ref);
  const ends = ref.kind === "team" || ref.kind === "project";
  if (holder === undefined || (ends && holder.kind !== "team")) {
    return !ends || isOwner(state, ref.id);
  }
  return (
    mayEdit(state, holder.id) &&
    (deletedAt(state, holder) === null || mayRestore(state, holder))
  );
}

/** Whether a label's name was given to another one since it was deleted. */
function nameTaken(state: WorkspaceState, { kind, id }: Ref): boolean {
  const label = kind === "label" ? state.label.get(id) : undefined;
  return (
    label !== undefined &&
    [...state.label.values()].some(
      (other) =>
        other.deletedAt === null &&
        (other.teamId ?? null) === (label.teamId ?? null) &&
        other.name.toLowerCase() === label.name.toLowerCase(),
    )
  );
}

/** Tasks by what they went to the trash with, and those that went by themselves. */
function sortTasks(state: WorkspaceState): {
  readonly alone: readonly Task[];
  readonly held: ReadonlyMap<string, readonly Task[]>;
} {
  const alone: Task[] = [];
  const held = new Map<string, Task[]>();
  for (const task of state.task.values()) {
    if (task.deletedAt === null) {
      continue;
    }
    const ref = { kind: "task", id: task.id } as const;
    const holder = wentWith(state, ref, task.deletedAt);
    if (holder === null) {
      if (!waits(state, ref)) {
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
function latestFirst(
  a: { readonly deletedAt: string | null },
  b: { readonly deletedAt: string | null },
): number {
  return OrderKeys.compare(b.deletedAt ?? "", a.deletedAt ?? "");
}

/** The things of a kind that went to the trash by themselves, without their tasks. */
function thingsOf(
  state: WorkspaceState,
  kind: ThingKind,
): Omit<TrashedThing, "tasks">[] {
  const things: Omit<TrashedThing, "tasks">[] = [];
  for (const { id, deletedAt: at } of state[kind].values()) {
    const ref = { kind, id };
    if (
      at !== null &&
      wentWith(state, ref, at) === null &&
      !waits(state, ref)
    ) {
      const holder = holdersOf(state, ref).at(-1);
      const taken = nameTaken(state, ref);
      things.push({
        ...ref,
        noun: THINGS[kind],
        name: nameOf(state, ref),
        place: holder === undefined ? null : nameOf(state, holder),
        deletedAt: at,
        nameTaken: taken,
        restorable: !taken && mayRestore(state, ref),
      });
    }
  }
  return things;
}

/** List the trash. What went there as part of something wider is under that, as it comes back with it. */
export function trashOf(state: WorkspaceState): Trash {
  const { alone, held } = sortTasks(state);
  const below = (task: Task, depth: number): TrashedTask[] => [
    { task, depth },
    ...[...(held.get(`task:${task.id}`) ?? [])]
      .sort((a, b) => OrderKeys.compare(a.order, b.order))
      .flatMap((child) => below(child, depth + 1)),
  ];
  const things = KINDS.flatMap((kind) => thingsOf(state, kind));
  return {
    things: things.sort(latestFirst).map((thing) => ({
      ...thing,
      tasks: held.get(`${thing.kind}:${thing.id}`) ?? [],
    })),
    tasks: [...alone].sort(latestFirst).flatMap((task) => below(task, 0)),
  };
}
