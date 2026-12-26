/** @file SnapshotStorage in IndexedDB, so the app opens instantly and works offline. */

import type { Command } from "@waymark/sync";

import type { LostChange } from "./lost-change.ts";
import type { Saved, Snapshot, SnapshotStorage } from "./ports.ts";

/** Where an account's queued command is: by the order they were made in. */
type QueueKey = [prefix: "queue", userId: string, order: number, id: string];

/**
 * Keeps each account's copy of the server's data, and its queued commands one by one. Every
 * tab adds and removes only its own commands, so tabs do not overwrite each other's work.
 */
export class IdbStorage implements SnapshotStorage {
  static readonly #dbName = "waymark";
  static readonly #store = "kv";
  /** Where versions up to 0.8 kept one account's snapshot and queue together. */
  static readonly #oldKey = "snapshot";

  #db: Promise<IDBDatabase> | null = null;
  readonly #keys = new Map<string, QueueKey>();
  #order = 0;

  /** Open the database once. */
  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(IdbStorage.#dbName, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(IdbStorage.#store);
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
      const transaction = db.transaction(IdbStorage.#store, "readwrite");
      const fail = (): void => {
        reject(transaction.error ?? new Error("IndexedDB did not save"));
      };
      transaction.oncomplete = () => {
        resolve();
      };
      transaction.onerror = fail;
      transaction.onabort = fail;
      work(transaction.objectStore(IdbStorage.#store));
    });
  }

  /** A request for something that Waymark wrote, so its shape is trusted. */
  static #typed<T>(request: IDBRequest): IDBRequest<T> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only this class writes to the store
    return request as IDBRequest<T>;
  }

  /** Wait for something that Waymark wrote. */
  static async #read<T>(request: IDBRequest): Promise<T> {
    return IdbStorage.#done(IdbStorage.#typed<T>(request));
  }

  /** Read what an account has here; the app wrote it, so its shape is trusted. */
  async load(userId: string): Promise<Saved | null> {
    try {
      await this.#moveOld(userId);
      const db = await this.#open();
      const store = db
        .transaction(IdbStorage.#store, "readonly")
        .objectStore(IdbStorage.#store);
      const range = IdbStorage.#allOf("queue", userId);
      const [snapshot, keys, commands, lost] = await Promise.all([
        IdbStorage.#read<Snapshot | undefined>(store.get(["snapshot", userId])),
        IdbStorage.#read<QueueKey[]>(store.getAllKeys(range)),
        IdbStorage.#read<Command[]>(store.getAll(range)),
        IdbStorage.#read<LostChange[]>(
          store.getAll(IdbStorage.#allOf("lost", userId)),
        ),
      ]);
      for (const key of keys) {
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
    const store = db
      .transaction(IdbStorage.#store, "readonly")
      .objectStore(IdbStorage.#store);
    const old = await IdbStorage.#read<Saved | undefined>(
      store.get(IdbStorage.#oldKey),
    );
    if (old?.userId !== userId) {
      return;
    }
    const { pending, ...snapshot } = old;
    await this.#write((kept) => {
      kept.put(snapshot, ["snapshot", userId]);
      this.#queue(kept, userId, pending);
      kept.delete(IdbStorage.#oldKey);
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
      const kept = IdbStorage.#typed<Snapshot | undefined>(store.get(key));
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
        const old = IdbStorage.#typed<Saved | undefined>(
          store.get(IdbStorage.#oldKey),
        );
        old.onsuccess = () => {
          if (old.result !== undefined) {
            this.#queue(store, old.result.userId, old.result.pending);
            store.delete(IdbStorage.#oldKey);
          }
        };
      }
    });
  }

  /** Wrap an IndexedDB request in a promise. */
  static async #done<T>(request: IDBRequest<T>): Promise<T> {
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
  static #allOf(sort: "queue" | "lost", userId: string): IDBKeyRange {
    return IDBKeyRange.bound([sort, userId], [sort, userId, []]);
  }
}
