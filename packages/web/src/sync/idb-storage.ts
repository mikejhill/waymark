/** @file SnapshotStorage in IndexedDB, so the app opens instantly and works offline. */

import type { Snapshot, SnapshotStorage } from "./ports.js";

const DB_NAME = "waymark";
const STORE = "kv";
const KEY = "snapshot";

/** Wrap an IndexedDB request in a promise. */
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
  });
}

/** Stores one snapshot per browser profile. */
export class IdbStorage implements SnapshotStorage {
  #db: Promise<IDBDatabase> | null = null;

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

  /** Run one request in a transaction. */
  async #run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.#open();
    return done(work(db.transaction(STORE, mode).objectStore(STORE)));
  }

  /** Read the snapshot; the app wrote it, so its shape is trusted. */
  async load(): Promise<Snapshot | null> {
    try {
      const value = (await this.#run("readonly", (store) => store.get(KEY))) as
        Snapshot | undefined;
      return value ?? null;
    } catch {
      return null;
    }
  }

  /** Replace the snapshot. */
  async save(snapshot: Snapshot): Promise<void> {
    await this.#run("readwrite", (store) => store.put(snapshot, KEY));
  }

  /** Remove the snapshot. */
  async clear(): Promise<void> {
    await this.#run("readwrite", (store) => store.delete(KEY));
  }
}
