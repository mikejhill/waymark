/** @file Applies commands for a user, persists the changes at a new revision, and serves changes since a revision. */

import { randomUUID } from "node:crypto";

import { Dates, OrderKeys } from "@waymark/core";
import {
  AccessCheck,
  AccountSettings,
  CommandError,
  CommandRunner,
  Commands,
  CommandSigner,
  Validator,
  type Applied,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import { ActivityFinder, type ActivityDraft } from "./activity.ts";
import { Attachments } from "./attachments.ts";
import { ClaimCheck } from "./claim-check.ts";
import type { CommandResult } from "./command-result.ts";
import { EntityRows } from "./entity-rows.ts";
import { Recipients, SharedCopies } from "./fan-out.ts";
import { NewsFinder } from "./news.ts";
import { Transactions } from "./transactions.ts";
import { Upkeep } from "./upkeep.ts";
import { WorkspaceCopies } from "./workspace-copies.ts";

/** Changes a client has not seen yet. */
export interface ChangeSet {
  readonly rev: number;
  /** Names the run of revisions this one belongs to; a restored backup starts another. */
  readonly epoch: string;
  /**
   * True when the client's revision is newer than the server's, of another epoch, or too old to
   * hear of every removal: it must discard its copy and take this one.
   */
  readonly reset: boolean;
  readonly changes: readonly (Change & { readonly rev: number })[];
}

/** The per-user command engine on top of the store. */
export class WorkspaceService {
  /** Changes that are kept together, and who hears of them. */
  readonly transactions: Transactions;
  /** The files that comments point at. */
  readonly attachments: Attachments;
  /** What goes by itself after a while. */
  readonly upkeep: Upkeep;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #copies: WorkspaceCopies;
  readonly #claims: ClaimCheck;

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
    const copies = new WorkspaceCopies(store, clock);
    const transactions = new Transactions({ store, clock, copies });
    this.#copies = copies;
    this.transactions = transactions;
    this.attachments = new Attachments(store, copies);
    this.#claims = new ClaimCheck(store, this.attachments);
    this.upkeep = new Upkeep({
      store,
      clock,
      copies,
      transactions,
      apply: (userId, command) => this.#applyOne(userId, command, false),
    });
  }

  /** The current state of a user's workspace. */
  state(userId: string): WorkspaceState {
    return this.#copies.state(userId);
  }

  /** Create the Inbox for a new user. Call inside the transaction that creates the user. */
  initialize(userId: string): void {
    const at = this.#clock.now().toISOString();
    const inbox = {
      id: randomUUID(),
      name: "Inbox",
      description: "",
      color: "slate",
      parentId: null,
      order: OrderKeys.between(null, null),
      isInbox: true,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
    this.#copies.write(userId, [
      { kind: "project", id: inbox.id, entity: inbox },
    ]);
  }

  /** Apply a batch of commands in order. Commands seen before return their recorded outcome. */
  apply(userId: string, commands: readonly Command[]): CommandResult[] {
    return this.transactions.run(() =>
      commands.map((command) =>
        this.#applyOne(
          userId,
          new CommandSigner(this.state(userId), userId).sign(command),
        ),
      ),
    );
  }

  /**
   * Apply the commands that `build` makes from a user's workspace, all or none.
   * @returns The workspace afterwards.
   * @throws CommandError when one of them cannot be applied.
   */
  act(
    userId: string,
    build: (state: WorkspaceState) => readonly Command[],
  ): WorkspaceState {
    return this.transactions.run(() => {
      for (const built of build(this.state(userId))) {
        const decoded = Commands.decode(built);
        if (!decoded.ok) {
          throw new CommandError("invalid", decoded.error);
        }
        const { error } = this.#applyOne(
          userId,
          new CommandSigner(this.state(userId), userId).sign(decoded.command),
        );
        if (error !== null) {
          throw new CommandError("invalid", error);
        }
      }
      return this.state(userId);
    });
  }

  /** Write changes the server itself decided on, such as a new member. Call inside `atomically`. */
  write(userId: string, changes: readonly Change[]): void {
    if (changes.length > 0) {
      this.#copies.write(userId, changes);
    }
  }

  /**
   * Write changes that came from outside, such as an import. Call inside `atomically`.
   * @throws CommandError when they break a rule of the workspace.
   */
  adopt(userId: string, changes: readonly Change[]): void {
    this.write(userId, changes);
    new Validator(this.state(userId)).check(changes);
  }

  /** Apply one command inside the batch transaction. */
  #applyOne(userId: string, command: Command, checked = true): CommandResult {
    const previous = this.#store.commands.find(userId, command.id);
    if (previous !== null) {
      return {
        id: command.id,
        status: previous.error === null ? "applied" : "rejected",
        error: previous.error,
      };
    }
    const at = this.#clock.now().toISOString();
    const state = this.state(userId);
    try {
      const result = CommandRunner.applyTo(state, command);
      if (checked) {
        new AccessCheck(state, userId).check(result.state, result.changes);
        this.#claims.check(userId, state, result.changes);
      }
      const rev = this.#accept(userId, state, command, result);
      this.#store.commands.insert(userId, command.id, { rev, error: null }, at);
      return { id: command.id, status: "applied", error: null };
    } catch (error: unknown) {
      if (!(error instanceof CommandError)) {
        throw error;
      }
      const rev = this.#store.users.find({ id: userId })?.rev ?? 0;
      this.#store.commands.insert(
        userId,
        command.id,
        { rev, error: error.message },
        at,
      );
      return { id: command.id, status: "rejected", error: error.message };
    }
  }

  /** Count the tasks someone completed on the day they saw, and take back the ones reopened. */
  #tally(
    userId: string,
    state: WorkspaceState,
    command: Command,
    entries: readonly ActivityDraft[],
  ): void {
    for (const { event, entityId, projectId } of entries) {
      if (event === "completed") {
        const day =
          command.type === "complete"
            ? (command.on ?? command.today)
            : this.#today(state);
        this.#store.activity.insertCompletion(
          { userId, day },
          entityId,
          projectId,
        );
      } else if (event === "reopened") {
        this.#store.activity.deleteLastCompletion(entityId);
      }
    }
  }

  /** Today's date where the user is. */
  #today(state: WorkspaceState): string {
    const now = this.#clock.now().getTime();
    return Dates.format(new AccountSettings(state).timeZone().local(now).date);
  }

  /** Keep a command's changes: in the user's workspace, the history, and everyone else's copies. */
  #accept(
    userId: string,
    before: WorkspaceState,
    command: Command,
    { state: after, changes }: Applied,
  ): number {
    const rev = this.#copies.write(userId, changes);
    const entries = new ActivityFinder(before, after).find(command, changes);
    this.transactions.record(userId, entries);
    this.#tally(userId, after, command, entries);
    for (const { kind, id, entity } of changes) {
      if (entity === null && !ClaimCheck.isPersonal(kind)) {
        this.#store.activity.deleteOf(id);
        this.#store.activity.forgetCompletionsOf(id);
      }
    }
    for (const other of new Recipients(before, after).of(changes, userId)) {
      const own = this.state(other);
      this.write(
        other,
        new SharedCopies(own).changesFor(other, before, after, changes),
      );
      this.transactions.tell(
        other,
        userId,
        new NewsFinder(other).find(before, after, changes),
      );
    }
    return rev;
  }

  /** Names this run of revisions. */
  epoch(): string {
    return this.#store.epoch();
  }

  /**
   * Changes after `since`, and the current revision. `seen` is the epoch the device last saw:
   * with another one, or none, its revision means nothing here, so it gets everything.
   */
  changesSince(userId: string, since: number, seen?: string): ChangeSet {
    const rev = this.#store.users.find({ id: userId })?.rev ?? 0;
    const epoch = this.#store.epoch();
    const reset =
      since > rev ||
      (since > 0 &&
        // It would not hear of removals that are forgotten by now.
        (seen !== epoch || since < this.#store.users.forgottenRev(userId)));
    const from = reset ? 0 : since;
    // A device that starts afresh has nothing to remove.
    const rows = this.#store.entities
      .since(userId, from)
      .filter(({ data }) => from > 0 || data !== null);
    const changes = rows.flatMap((row) => {
      const change = EntityRows.decode(row);
      return change === null ? [] : [{ ...change, rev: row.rev }];
    });
    return { rev, epoch, reset, changes };
  }

  /** Drop the cached state of a user who was removed. */
  forget(userId: string): void {
    this.#copies.forget(userId);
  }

  /** Drop cached state, for example after a restore from backup. */
  invalidate(): void {
    this.#copies.invalidate();
  }
}
