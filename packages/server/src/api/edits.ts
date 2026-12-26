/** @file Changes that other programs ask for. */

import { randomUUID } from "node:crypto";

import {
  CommandError,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { Finder, type Kind } from "./finder.ts";

/** Makes changes for a user, all or none. */
export class Edits {
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor(workspace: WorkspaceService, clock: Clock) {
    this.#workspace = workspace;
    this.#clock = clock;
  }

  /** What builders need, with dates as they are where the user is. */
  context(state: WorkspaceState): ActionContext {
    return {
      state,
      now: this.#clock.now(),
      newId: randomUUID,
    };
  }

  /** Make changes, all or none; returns the workspace afterwards. */
  act(
    userId: string,
    build: (context: ActionContext) => readonly Command[],
  ): WorkspaceState {
    try {
      return this.#workspace.act(userId, (state) => build(this.context(state)));
    } catch (error: unknown) {
      throw error instanceof CommandError
        ? new HttpError(400, "badRequest", error.message)
        : error;
    }
  }

  /** Make changes that create one entity; returns it. */
  create<K extends Kind>(
    userId: string,
    kind: K,
    build: (context: ActionContext) => readonly Command[],
  ): NonNullable<ReturnType<WorkspaceState[K]["get"]>> {
    let id = "";
    const state = this.act(userId, (context) => {
      const commands = build(context);
      for (const command of commands) {
        if (command.type === "put" && command.target.kind === kind) {
          id = command.target.value.id;
        }
      }
      return commands;
    });
    return new Finder(state).find(kind, id);
  }
}
