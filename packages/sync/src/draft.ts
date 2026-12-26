/** @file The changes a command has made so far, and the state they lead to. */

import { CommandError } from "./errors.ts";
import {
  WorkspaceStates,
  type Change,
  type Entities,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.ts";

/** Accumulates changes while a command runs. */
export class Draft {
  #state: WorkspaceState;
  readonly #changes = new Map<string, Change>();

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The state with every change so far. */
  get state(): WorkspaceState {
    return this.#state;
  }

  /** Every change so far, one per entity. */
  get changes(): Change[] {
    return [...this.#changes.values()];
  }

  /** Record a change. */
  set(change: Change): void {
    this.#state = WorkspaceStates.withChange(this.#state, change);
    this.#changes.set(`${change.kind}:${change.id}`, change);
  }

  /** Look up an entity, failing when it does not exist. */
  require<K extends EntityKind>(kind: K, id: string): EntityMap[K] {
    const entities: Entities = this.#state;
    const map: ReadonlyMap<string, EntityMap[K]> = entities[kind];
    const entity = map.get(id);
    if (entity === undefined) {
      throw new CommandError("notFound", `No ${kind} with id ${id}`);
    }
    return entity;
  }
}
