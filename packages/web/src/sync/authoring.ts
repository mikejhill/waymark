/** @file Trying commands on the workspace before they wait for the server. */

import {
  AccessCheck,
  CommandError,
  CommandRunner,
  Commands,
  CommandSigner,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

/** What commands did here, or why they cannot be made. */
export type Authored =
  | {
      readonly ok: true;
      readonly state: WorkspaceState;
      readonly changes: readonly Change[];
      /** The commands, signed by the user who made them. */
      readonly commands: readonly Command[];
    }
  | { readonly ok: false; readonly error: string };

/** The result of dispatching commands locally. */
export type DispatchResult =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Makes commands on behalf of a user, all or none. */
export class Authoring {
  readonly #userId: string;

  constructor(userId: string) {
    this.#userId = userId;
  }

  /** Sign, check, and apply commands to a state, one after another. */
  author(before: WorkspaceState, unsigned: readonly Command[]): Authored {
    let state = before;
    const changes: Change[] = [];
    const commands: Command[] = [];
    try {
      for (const each of unsigned) {
        const decoded = Commands.decode(
          new CommandSigner(state, this.#userId).sign(each),
        );
        if (!decoded.ok) {
          return { ok: false, error: `Not saved: ${decoded.error}` };
        }
        const { command } = decoded;
        const result = CommandRunner.applyTo(state, command);
        new AccessCheck(state, this.#userId).check(
          result.state,
          result.changes,
        );
        commands.push(command);
        state = result.state;
        changes.push(...result.changes);
      }
    } catch (error: unknown) {
      if (error instanceof CommandError) {
        return { ok: false, error: error.message };
      }
      throw error;
    }
    return { ok: true, state, changes, commands };
  }
}
