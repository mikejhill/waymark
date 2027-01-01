/** @file Undo: commands that take back what an action did, and nothing that happened since. */

import { CommandRunner } from "./apply.ts";
import type { Command, PutTarget } from "./commands.ts";
import { Contents } from "./contents.ts";
import { EntityDiff } from "./entity-diff.ts";
import { FocusMarks } from "./focus.ts";
import {
  ENTITY_KINDS,
  type Change,
  type Entity,
  type EntityKind,
  type WorkspaceState,
} from "./state.ts";

/** One entity before and after an action; undefined before it was made, null after it was purged. */
interface Step {
  readonly kind: Exclude<EntityKind, "member">;
  readonly id: string;
  readonly before: Entity | undefined;
  readonly after: Entity | null;
  /** Whether it went to the trash at the moment of things that were there already, and may stay without it. */
  readonly joined: boolean;
}

/** What an action did, kept so that it can be undone. */
export type Done = readonly Step[];

/** What undo needs to write commands. */
export interface UndoContext {
  readonly now: Date;
  readonly newId: () => string;
}

/** Builds the commands one after the other, each against the state the ones before it leave. */
export class Undoing {
  /** Kinds that hold nothing and have no trash anyone sees, so undoing one removes it. */
  static readonly #plainKinds: ReadonlySet<EntityKind> = new Set([
    "display",
    "setting",
    "notification",
  ]);
  /** Fields that say what something is in, or attached to. */
  static readonly #places = [
    "taskId",
    "parentId",
    "sectionId",
    "projectId",
    "folderId",
    "teamId",
  ];
  /** Fields that only a whole entity can carry, by kind. */
  static readonly #wholeOnly: Partial<Record<EntityKind, readonly string[]>> = {
    comment: ["authorId"],
    folder: ["teamId"],
  };

  readonly commands: Command[] = [];
  #state: WorkspaceState;
  readonly #context: UndoContext;

  constructor(state: WorkspaceState, context: UndoContext) {
    this.#state = state;
    this.#context = context;
  }

  /**
   * Take back what an action did. What it deleted comes back first, because other things may
   * return to it, and what it made goes last, because other things may have to leave it. What it
   * restored goes once what stays has left it.
   */
  undo(done: Done): void {
    const keysOf = (steps: Done): ReadonlySet<string> =>
      new Set(steps.map(({ kind, id }) => `${kind}:${id}`));
    const going = keysOf(
      done.filter(({ before }) => (before?.deletedAt ?? null) !== null),
    );
    const still = this.#withoutMoved(done);
    still.forEach((step) => {
      this.#unmove(step, going);
    });
    done.forEach((step) => {
      if (Undoing.#isFocus(step)) {
        this.#unfocus(step);
      } else {
        this.#unedit(step);
      }
    });
    const mine = keysOf(done);
    still.forEach((step) => {
      this.#unmove(step, mine);
    });
    done.forEach((step) => {
      this.#unmake(step);
    });
  }

  /** What an action did, from the state before it and its changes. Members are the server's to change. */
  static stepsOf(before: WorkspaceState, changes: readonly Change[]): Done {
    const last = new Map(
      changes.map((change) => [`${change.kind}:${change.id}`, change]),
    );
    const entityOf = (kind: EntityKind, id: string): Entity | undefined =>
      before[kind].get(id) ?? last.get(`${kind}:${id}`)?.entity ?? undefined;
    // What holds something comes before it, so that it goes and comes back with it.
    const depth = (kind: EntityKind, id: string | null): number => {
      const entity = id === null ? undefined : entityOf(kind, id);
      return entity === undefined || !("parentId" in entity)
        ? 0
        : 1 + depth(kind, entity.parentId);
    };
    const rank = ({ kind, id }: Step): number =>
      ENTITY_KINDS.indexOf(kind) * 100 + depth(kind, id);
    const trashed = new Set<string | null | undefined>(
      ENTITY_KINDS.flatMap((kind) =>
        [...before[kind].values()].map(({ deletedAt }) => deletedAt),
      ),
    );
    return [...last.values()]
      .flatMap(({ kind, id, entity }): Step[] =>
        kind === "member"
          ? []
          : [
              {
                kind,
                id,
                before: before[kind].get(id),
                after: entity,
                joined: trashed.has(entity?.deletedAt),
              },
            ],
      )
      .sort((a, b) => rank(a) - rank(b));
  }

  /**
   * Commands that undo an action in the workspace as it is now.
   * @returns Nothing when everything the action did has changed since.
   * @throws CommandError when the old state is no longer possible, such as a project that is gone.
   */
  static commandsFor(
    state: WorkspaceState,
    done: Done,
    context: UndoContext,
  ): Command[] {
    const undoing = new Undoing(state, context);
    undoing.undo(done);
    return undoing.commands;
  }

  /**
   * Remove what the action made. It goes to the trash, because others may have added to it,
   * also where this device has not heard of it yet.
   */
  #unmake({ kind, id, before, after }: Step): void {
    const current: Entity | undefined = this.#state[kind].get(id);
    if (
      before !== undefined ||
      current === undefined ||
      Undoing.#isFocus({ kind, id })
    ) {
      return;
    }
    if (Undoing.#plainKinds.has(kind)) {
      if (after === null || !EntityDiff.isUnchanged(after, current)) {
        return;
      }
      this.#add({ id: this.#id(), type: "purge", kind, entityId: id });
    } else if (current.deletedAt === null) {
      this.#trash("delete", kind, id, this.#at());
    }
  }

  /** The steps about what is where the action left it, and not in or attached to what someone moved since. */
  #withoutMoved(done: Done): Done {
    const moved = new Set<unknown>();
    // What holds something comes before it.
    return done.filter((step) => {
      const { id, after } = step;
      const isMoved =
        this.#hasMoved(step) ||
        (after !== null &&
          Undoing.#places.some((name) => moved.has(Reflect.get(after, name))));
      if (isMoved) {
        moved.add(id);
      }
      return !isMoved;
    });
  }

  /** Whether something is in another place than the action left it in. */
  #hasMoved({ kind, id, after }: Step): boolean {
    const current: Entity | undefined = this.#state[kind].get(id);
    return (
      after !== null &&
      current !== undefined &&
      Undoing.#places.some(
        (name) => Reflect.get(after, name) !== Reflect.get(current, name),
      )
    );
  }

  /** Bring back what was deleted, and put back in the trash what was restored. */
  #unmove(
    { kind, id, before, after, joined }: Step,
    along: ReadonlySet<string>,
  ): void {
    if (before === undefined) {
      return;
    }
    const current: Entity | undefined = this.#state[kind].get(id);
    if (current === undefined) {
      // Only what the action itself purged comes back; what someone else purged stays gone.
      if (after === null) {
        this.#put(kind, before);
      }
      return;
    }
    if (after?.deletedAt !== current.deletedAt) {
      return;
    }
    if (before.deletedAt === null && after.deletedAt !== null) {
      this.#revive(kind, current, joined);
    }
    if (before.deletedAt !== null && after.deletedAt === null) {
      this.#retrash(kind, id, before.deletedAt, along);
    }
  }

  /** Bring something back with what went along with it, or `alone` where more has that moment than did. */
  #revive(kind: Step["kind"], current: Entity, alone: boolean): void {
    if (alone) {
      this.#put(kind, { ...current, deletedAt: null, updatedAt: this.#at() });
    } else {
      this.#trash("restore", kind, current.id, this.#at());
    }
  }

  /**
   * Put back in the trash what the action restored, at the moment it went there before, so that
   * it still belongs with what went with it then, unless it holds more than may go along.
   */
  #retrash(
    kind: Step["kind"],
    id: string,
    at: string,
    along: ReadonlySet<string>,
  ): void {
    // What came back along with it may hold something else by now.
    if (!new Contents(this.#state).holdsLive(kind, id, along)) {
      this.#trash("delete", kind, id, at);
    }
  }

  /** Whether something is the focus of the day. */
  static #isFocus({ kind, id }: Pick<Step, "kind" | "id">): boolean {
    return kind === "setting" && id === "focus";
  }

  /**
   * Take back a choice of what to focus on. It counts as made when the choice was, so that it does
   * nothing to the focus of a later day that another device has chosen by then.
   */
  #unfocus({ id, before, after }: Step): void {
    const current = this.#state.setting.get(id);
    if (
      after === null ||
      !("value" in after) ||
      current?.value !== after.value
    ) {
      return;
    }
    const old = before !== undefined && "value" in before ? before.value : null;
    this.#add({
      id: this.#id(),
      type: "update",
      at: after.updatedAt,
      target: {
        kind: "setting",
        id,
        changes: { value: FocusMarks.undone(old, after.value) },
      },
    });
  }

  /** Give fields their old values, except those that changed again since. */
  #unedit({ kind, id, before, after }: Step): void {
    const current: Entity | undefined = this.#state[kind].get(id);
    if (before === undefined || after === null || current === undefined) {
      return;
    }
    const values = EntityDiff.oldValues(before, after, current);
    if (values.size === 0) {
      return;
    }
    const changes = Object.fromEntries(values);
    // An update cannot clear an optional field or carry some others.
    const whole = [...values].some(
      ([name, value]) =>
        value === undefined ||
        Undoing.#wholeOnly[kind]?.includes(name) === true,
    );
    if (whole) {
      this.#put(kind, { ...current, ...changes });
      return;
    }
    this.#add({
      id: this.#id(),
      type: "update",
      at: this.#at(),
      target: { kind, id, changes },
    });
  }

  /** Move an entity and what it holds into or out of the trash. */
  #trash(
    type: "delete" | "restore",
    kind: Step["kind"],
    entityId: string,
    at: string,
  ): void {
    this.#add({ id: this.#id(), type, at, kind, entityId });
  }

  /** Write a whole entity. */
  #put(kind: Step["kind"], entity: Entity): void {
    // Optional fields that were never set are left out, as they were.
    const value = Object.fromEntries(
      Object.entries(entity).filter(([, field]) => field !== undefined),
    );
    this.#add({
      id: this.#id(),
      type: "put",
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the kind comes with its own entity
      target: { kind, value } as unknown as PutTarget,
    });
  }

  /** Keep a command, unless there is nothing left for it to do. */
  #add(command: Command): void {
    const { state, changes } = CommandRunner.applyTo(this.#state, command);
    if (changes.length > 0) {
      this.#state = state;
      this.commands.push(command);
    }
  }

  /** A new command id. */
  #id(): string {
    return this.#context.newId();
  }

  /** The time of the undo. */
  #at(): string {
    return this.#context.now.toISOString();
  }
}
