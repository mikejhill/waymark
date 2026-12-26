/** @file The server's data as changes, which is how it comes and how the device keeps it. */

import {
  ENTITY_KINDS,
  WorkspaceStates,
  type Change,
  type WorkspaceState,
} from "@waymark/sync";

/** Puts changes into a workspace, and takes them out again. */
export class StateChanges {
  /** A state with changes from the server in it. */
  static into(
    state: WorkspaceState,
    changes: readonly Change[],
  ): WorkspaceState {
    return changes.reduce(
      (before, change) => WorkspaceStates.withChange(before, change),
      state,
    );
  }

  /** Every entity in a state, as changes, for saving a snapshot. */
  static all(state: WorkspaceState): Change[] {
    return ENTITY_KINDS.flatMap((kind) =>
      [...state[kind].values()].map(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- an entity of this map is of its kind
        (entity) => ({ kind, id: entity.id, entity }) as Change,
      ),
    );
  }
}
