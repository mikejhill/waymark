/** @file SnapshotStorage in IndexedDB, so the app opens instantly and works offline. */

import type { Command } from "@waymark/sync";

import type { LostChange } from "./lost-change.ts";
import type { Saved, Snapshot, SnapshotStorage } from "./ports.ts";

const DB_NAME = "waymark";
const STORE = "kv";
/** Where versions up to 0.8 kept one account's snapshot and queue together. */
const OLD_KEY = "snapshot";

/** Where an account's queued command is: by the order they were made in. */
type QueueKey = [prefix: "queue", userId: string, order: number, id: string];

/** Wrap an IndexedDB request in a promise. */
async function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
  });
}

/** The keys of everything of one sort that an account has here. */
function allOf(sort: "queue" | "lost", userId: string): IDBKeyRange {
  return IDBKeyRange.bound([sort, userId], [sort, userId, []]);
}

/**
 * Keeps each account's copy of the server's data, and its queued commands one by one. Every
 * tab adds and removes only its own commands, so tabs do not overwrite each other's work.
 */
export class IdbStorage implements SnapshotStorage {
  #db: Promise<IDBDatabase> | null = null;
  readonly #keys = new Map<string, QueueKey>();
  #order = 0;

  /** Open the database once. */
  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error("IndexedDB is not available"));
      };
    });
    return this.#db;
  }

  /** Make changes in one transaction; resolves once they are on the disk. */
  async #write(work: (store: IDBObjectStore) => void): Promise<void> {
    const db = await this.#open();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      const fail = (): void => {
        reject(transaction.error ?? new Error("IndexedDB did not save"));
      };
      transaction.oncomplete = () => {
        resolve();
      };
      transaction.onerror = fail;
      transaction.onabort = fail;
      work(transaction.objectStore(STORE));
    });
  }

  /** Read what an account has here; the app wrote it, so its shape is trusted. */
  async load(userId: string): Promise<Saved | null> {
    try {
      await this.#moveOld(userId);
      const db = await this.#open();
      const store = db.transaction(STORE, "readonly").objectStore(STORE);
      const range = allOf("queue", userId);
      const [snapshot, keys, commands, lost] = await Promise.all([
        done(
          store.get(["snapshot", userId]) as IDBRequest<Snapshot | undefined>,
        ),
        done(store.getAllKeys(range)),
        done(store.getAll(range) as IDBRequest<Command[]>),
        done(store.getAll(allOf("lost", userId)) as IDBRequest<LostChange[]>),
      ]);
      for (const key of keys as QueueKey[]) {
        this.#keys.set(key[3], key);
        // New ones come after these, also when the clock was set back.
        this.#order = Math.max(this.#order, key[2]);
      }
      return snapshot === undefined &&
        commands.length === 0 &&
        lost.length === 0
        ? null
        : {
            ...(snapshot ?? { userId, rev: 0, changes: [] }),
            pending: commands,
            lost,
          };
    } catch {
      return null;
    }
  }

  /** Move what an earlier version kept, if it is this account's. */
  async #moveOld(userId: string): Promise<void> {
    const db = await this.#open();
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    const old = (await done(store.get(OLD_KEY))) as Saved | undefined;
    if (old?.userId !== userId) {
      return;
    }
    const { pending, ...snapshot } = old;
    await this.#write((kept) => {
      kept.put(snapshot, ["snapshot", userId]);
      this.#queue(kept, userId, pending);
      kept.delete(OLD_KEY);
    });
  }

  /** Add commands after every one made before. */
  #queue(
    store: IDBObjectStore,
    userId: string,
    commands: readonly Command[],
  ): void {
    for (const command of commands) {
      this.#order = Math.max(this.#order + 1, Date.now() * 1000);
      const key: QueueKey = ["queue", userId, this.#order, command.id];
      this.#keys.set(command.id, key);
      store.put(command, key);
    }
  }

  /** Keep commands until `save` says they are settled. */
  async enqueue(userId: string, commands: readonly Command[]): Promise<void> {
    await this.#write((store) => {
      this.#queue(store, userId, commands);
    });
  }

  /** Replace an older snapshot, drop the settled commands, and keep the lost ones' words. */
  async save(
    snapshot: Snapshot,
    settled: readonly string[],
    lost: readonly LostChange[],
  ): Promise<void> {
    const { userId, rev, epoch } = snapshot;
    await this.#write((store) => {
      const key = ["snapshot", userId];
      const kept = store.get(key) as IDBRequest<Snapshot | undefined>;
      kept.onsuccess = () => {
        // Another tab may have heard from the server since.
        const isNewer =
          kept.result?.epoch === epoch && (kept.result?.rev ?? 0) > rev;
        if (!isNewer) {
          store.put(snapshot, key);
        }
      };
      for (const change of lost) {
        store.put(change, ["lost", userId, change.id]);
      }
      for (const id of settled) {
        const queued = this.#keys.get(id);
        if (queued !== undefined) {
          store.delete(queued);
        }
      }
    });
    for (const id of settled) {
      this.#keys.delete(id);
    }
  }

  /** Forget lost changes. */
  async forget(userId: string, ids: readonly string[]): Promise<void> {
    await this.#write((store) => {
      for (const id of ids) {
        store.delete(["lost", userId, id]);
      }
    });
  }

  /** Remove an account's copy, or everyone's; changes that wait are kept by themselves. */
  async clear(userId: string | null): Promise<void> {
    await this.#write((store) => {
      store.delete(
        userId === null
          ? IDBKeyRange.bound(["snapshot"], ["snapshot", []])
          : ["snapshot", userId],
      );
      if (userId === null) {
        const old = store.get(OLD_KEY) as IDBRequest<Saved | undefined>;
        old.onsuccess = () => {
          if (old.result !== undefined) {
            this.#queue(store, old.result.userId, old.result.pending);
            store.delete(OLD_KEY);
          }
        };
      }
    });
  }
}
