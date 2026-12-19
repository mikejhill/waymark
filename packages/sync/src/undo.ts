/** @file Undo: commands that take back what an action did, and nothing that happened since. */

import { applyCommand, holdsLive } from "./apply.js";
import type { Command, PutTarget } from "./commands.js";
import {
  ENTITY_KINDS,
  type Change,
  type Entity,
  type EntityKind,
  type WorkspaceState,
} from "./state.js";

/** One entity before and after an action; undefined before it was made, null after it was purged. */
interface Step {
  readonly kind: Exclude<EntityKind, "member">;
  readonly id: string;
  readonly before: Entity | undefined;
  readonly after: Entity | null;
}

/** What an action did, kept so that it can be undone. */
export type Done = readonly Step[];

/** What undo needs to write commands. */
export interface UndoContext {
  readonly now: Date;
  readonly newId: () => string;
}

/** Kinds that hold nothing and have no trash anyone sees, so undoing one removes it. */
const PLAIN_KINDS: ReadonlySet<EntityKind> = new Set([
  "display",
  "setting",
  "notification",
]);

/** Fields that say when something changed, not what. */
const BOOKKEEPING = new Set(["id", "createdAt", "updatedAt", "deletedAt"]);

/** Fields that only a whole entity can carry, by kind. */
const WHOLE_ONLY: Partial<Record<EntityKind, readonly string[]>> = {
  comment: ["authorId"],
  folder: ["teamId"],
};

/** What an action did, from the state before it and its changes. Members are the server's to change. */
export function doneOf(
  before: WorkspaceState,
  changes: readonly Change[],
): Done {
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
  return [...last.values()]
    .flatMap(({ kind, id, entity }): Step[] =>
      kind === "member"
        ? []
        : [{ kind, id, before: before[kind].get(id), after: entity }],
    )
    .sort((a, b) => rank(a) - rank(b));
}

/** An entity's fields by name. */
function fieldsOf(entity: Entity): ReadonlyMap<string, unknown> {
  return new Map<string, unknown>(Object.entries(entity));
}

/** Whether two field values are the same. */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The fields an action changed that nobody changed again, with their old values. */
function oldValues(
  before: Entity,
  after: Entity,
  current: Entity,
): ReadonlyMap<string, unknown> {
  const old = fieldsOf(before);
  const made = fieldsOf(after);
  const now = fieldsOf(current);
  const changed = [...new Set([...old.keys(), ...made.keys()])].filter(
    (name) =>
      !BOOKKEEPING.has(name) &&
      !same(old.get(name), made.get(name)) &&
      same(now.get(name), made.get(name)),
  );
  return new Map(changed.map((name) => [name, old.get(name)]));
}

/** Whether nobody changed an entity since the action. */
function unchanged(after: Entity, current: Entity): boolean {
  const now = fieldsOf(current);
  return [...fieldsOf(after)].every(
    ([name, value]) => BOOKKEEPING.has(name) || same(value, now.get(name)),
  );
}

/** Builds the commands one after the other, each against the state the ones before it leave. */
class Undoing {
  readonly commands: Command[] = [];
  #state: WorkspaceState;
  readonly #context: UndoContext;

  constructor(state: WorkspaceState, context: UndoContext) {
    this.#state = state;
    this.#context = context;
  }

  /**
   * Take back what an action did. What it deleted comes back first, because other things may
   * return to it, and what it made goes last, because other things may have to leave it.
   */
  undo(done: Done): void {
    const mine = new Set(done.map(({ kind, id }) => `${kind}:${id}`));
    done.forEach((step) => {
      this.#unmove(step, mine);
    });
    done.forEach((step) => {
      this.#unedit(step);
    });
    done.forEach((step) => {
      this.#unmake(step);
    });
  }

  /**
   * Remove what the action made. It goes to the trash, because others may have added to it,
   * also where this device has not heard of it yet.
   */
  #unmake({ kind, id, before, after }: Step): void {
    const current: Entity | undefined = this.#state[kind].get(id);
    if (before !== undefined || current === undefined) {
      return;
    }
    if (PLAIN_KINDS.has(kind)) {
      if (after === null || !unchanged(after, current)) {
        return;
      }
      this.#add({ id: this.#id(), type: "purge", kind, entityId: id });
    } else if (current.deletedAt === null) {
      this.#trash("delete", kind, id, this.#at());
    }
  }

  /** Bring back what was deleted, and put back in the trash what was restored. */
  #unmove({ kind, id, before, after }: Step, mine: ReadonlySet<string>): void {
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
      this.#trash("restore", kind, id, this.#at());
    }
    if (before.deletedAt !== null && after.deletedAt === null) {
      this.#retrash(kind, id, before.deletedAt, mine);
    }
  }

  /**
   * Put back in the trash what the action restored, at the moment it went there before, so that
   * it still belongs with what went with it then.
   */
  #retrash(
    kind: Step["kind"],
    id: string,
    at: string,
    mine: ReadonlySet<string>,
  ): void {
    // What came back along with it may hold something else by now.
    if (!holdsLive(this.#state, kind, id, mine)) {
      this.#trash("delete", kind, id, at);
    }
  }

  /** Give fields their old values, except those that changed again since. */
  #unedit({ kind, id, before, after }: Step): void {
    const current: Entity | undefined = this.#state[kind].get(id);
    if (before === undefined || after === null || current === undefined) {
      return;
    }
    const values = oldValues(before, after, current);
    if (values.size === 0) {
      return;
    }
    const changes = Object.fromEntries(values);
    // An update cannot clear an optional field or carry some others.
    const whole = [...values].some(
      ([name, value]) =>
        value === undefined || WHOLE_ONLY[kind]?.includes(name) === true,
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
      target: { kind, value } as unknown as PutTarget,
    });
  }

  /** Keep a command, unless there is nothing left for it to do. */
  #add(command: Command): void {
    const { state, changes } = applyCommand(this.#state, command);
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

/**
 * Commands that undo an action in the workspace as it is now.
 * @returns Nothing when everything the action did has changed since.
 * @throws CommandError when the old state is no longer possible, such as a project that is gone.
 */
export function undoCommands(
  state: WorkspaceState,
  done: Done,
  context: UndoContext,
): Command[] {
  const undoing = new Undoing(state, context);
  undoing.undo(done);
  return undoing.commands;
}
