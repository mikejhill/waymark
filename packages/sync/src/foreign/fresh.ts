/** @file Ids, times, and places for things made while reading a file. */

import { OrderKeys } from "@waymark/core";
import type { Project } from "@waymark/core";

/** Gives new things an id, a time, and a place after everything before them. */
export class Fresh {
  readonly #now: string;
  #order: string | null = null;
  #count = 0;

  constructor(now: string) {
    this.#now = now;
  }

  /** When everything is made. */
  get now(): string {
    return this.#now;
  }

  /** A new id. */
  id(): string {
    this.#count++;
    return String(this.#count);
  }

  /** What every entity has. */
  base(): Pick<Project, "id" | "createdAt" | "updatedAt" | "deletedAt"> {
    return {
      id: this.id(),
      createdAt: this.#now,
      updatedAt: this.#now,
      deletedAt: null,
    };
  }

  /** A place after everything before it. */
  next(): string {
    this.#order = OrderKeys.between(this.#order, null);
    return this.#order;
  }
}
