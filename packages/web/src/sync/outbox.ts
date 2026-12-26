/** @file The changes made here that the server does not have yet, and what the device keeps of them. */

import {
  Commands,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { LostChanges, type LostChange } from "./lost-change.ts";
import type { Saved, Seen, SnapshotStorage } from "./ports.ts";

/** Whether changes that wait are on this device; until they are, closing the page loses them. */
export type Kept = "yes" | "saving" | "no";

/** Holds the commands that wait for the server, and keeps them on the device. */
export class Outbox {
  /** The most commands the server takes at once. */
  static readonly #maxBatch = 500;
  /** The most text to send at once: UTF-8 can triple it, and the server takes 2 MiB. */
  static readonly #maxBatchChars = 600_000;

  readonly #storage: SnapshotStorage;
  readonly #userId: string;
  #waiting: readonly Command[] = [];
  #lost: readonly LostChange[] = [];
  /** Commands that no longer wait, but are still on the device. */
  #settled: string[] = [];
  /** Waiting commands that are not on the device yet, and whether they are on their way there. */
  #unkept: readonly Command[] = [];
  #keeping = false;
  /** False while the device does not keep what waits. */
  #works = true;
  /** The revision the device has, so that an unchanged one is not written again. */
  #savedAs = "";

  constructor(storage: SnapshotStorage, userId: string) {
    this.#storage = storage;
    this.#userId = userId;
  }

  /** The commands that wait, oldest first. */
  get waiting(): readonly Command[] {
    return this.#waiting;
  }

  /** Changes that could not be kept, until the user has seen them. */
  get lost(): readonly LostChange[] {
    return this.#lost;
  }

  /** Whether what waits is on the device by now. */
  get kept(): Kept {
    if (this.#unkept.length === 0) {
      return "yes";
    }
    return this.#works ? "saving" : "no";
  }

  /** What being offline means for the changes made here. */
  get offlineMessage(): string {
    return this.#works
      ? "Can't reach the server; changes are saved on this device"
      : "Can't reach the server, and this browser did not save your changes; keep this page open";
  }

  /** The commands at the front that fit in one request; always at least one, when any wait. */
  firstBatch(): readonly Command[] {
    let size = 0;
    const end = this.#waiting
      .slice(0, Outbox.#maxBatch)
      .findIndex((command, index) => {
        size += JSON.stringify(command).length;
        return index > 0 && size > Outbox.#maxBatchChars;
      });
    return this.#waiting.slice(0, end === -1 ? Outbox.#maxBatch : end);
  }

  /** Take in what waited on the device; changes made while it was read come after that. */
  restore({ pending, lost }: Pick<Saved, "pending" | "lost">): void {
    this.#lost = lost;
    this.#waiting = [...this.#readable(pending), ...this.#waiting];
  }

  /** Let commands wait for the server. */
  add(commands: readonly Command[]): void {
    this.#waiting = [...this.#waiting, ...commands];
    this.#unkept = [...this.#unkept, ...commands];
  }

  /** Let commands wait no longer, here and on the device. */
  settle(ids: readonly string[]): void {
    const gone = new Set(ids);
    this.#settled.push(...ids);
    const stays = (command: Command): boolean => !gone.has(command.id);
    this.#waiting = this.#waiting.filter(stays);
    this.#unkept = this.#unkept.filter(stays);
  }

  /** Remember a change that could not be kept, so that the user hears of it. */
  lose(view: WorkspaceState, command: Command, reason: string): void {
    this.#lost = [...this.#lost, LostChanges.of(view, command, reason)];
  }

  /** Forget the changes that could not be kept, once the user has seen them. */
  dismissLost(): void {
    const seen = this.#lost.map(({ id }) => id);
    this.#lost = [];
    // At worst they are shown once more.
    this.#storage.forget(this.#userId, seen).catch(() => undefined);
  }

  /**
   * Keep what is not on the device yet, in the order it was made. What could not be kept is
   * tried again with every later change and every sync.
   * @returns False when this was going on already.
   */
  async keep(): Promise<boolean> {
    if (this.#keeping) {
      return false;
    }
    this.#keeping = true;
    try {
      while (this.#unkept.length > 0) {
        const batch = this.#unkept;
        await this.#storage.enqueue(this.#userId, batch);
        this.#unkept = this.#unkept.filter(
          (command) => !batch.includes(command),
        );
      }
      this.#works = true;
    } catch {
      this.#works = false;
    } finally {
      this.#keeping = false;
    }
    return true;
  }

  /**
   * Save the server's data on the device, if it changed. The commands it includes leave the
   * queue there, and the ones that were lost are kept as such, all at once. The data is asked
   * for only when it is written.
   */
  async save(
    { rev, epoch }: Seen,
    changesNow: () => readonly Change[],
  ): Promise<void> {
    const stamp = `${String(rev)} ${epoch ?? ""}`;
    const settled = this.#settled;
    if (stamp === this.#savedAs && settled.length === 0) {
      return;
    }
    const lost = this.#lost.filter(({ id }) => settled.includes(id));
    this.#settled = [];
    try {
      await this.#storage.save(
        { userId: this.#userId, rev, epoch, changes: changesNow() },
        settled,
        lost,
      );
      this.#savedAs = stamp;
    } catch {
      // Sending a command twice does no harm, so these only wait for the next save.
      this.#settled.push(...settled);
    }
  }

  /** The commands that can still be sent; this version may refuse what an older one made. */
  #readable(commands: readonly Command[]): Command[] {
    return commands.filter((command) => {
      const decoded = Commands.decode(command);
      if (!decoded.ok) {
        this.#lost = [
          ...this.#lost,
          LostChanges.unreadable(command, decoded.error),
        ];
        this.settle([command.id]);
      }
      return decoded.ok;
    });
  }
}
