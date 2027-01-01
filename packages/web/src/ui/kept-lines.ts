/** @file New tasks that were not finished, kept on this device so that closing the page does not lose them. */

import { Schemas } from "@waymark/sync";

import type { UnfinishedLine } from "./unfinished-line.ts";

/** A line as it is kept, and when it was typed in last. */
interface KeptLine {
  readonly line: UnfinishedLine;
  readonly at: number;
}

/** Keeps each person's unfinished new tasks, each by itself, so that two tabs do not write over each other's. */
export class KeptLines {
  /** Where they are kept: under the person, and the place each was typed in. */
  static readonly #prefix = "waymark.unfinished/";

  /** What each part of a line has to be. */
  static readonly #parts: Readonly<
    Record<string, (value: unknown) => boolean>
  > = {
    text: (value) => typeof value === "string",
    disabled: (value) => KeptLines.#isList(value, "number"),
    written: (value) =>
      value === undefined || KeptLines.#isList(value, "number"),
    description: (value) => value === undefined || typeof value === "string",
    picks: (value) =>
      value === undefined ||
      (KeptLines.#isRecord(value) &&
        Object.entries(value).every(([field, picked]) =>
          KeptLines.#isPick(field, picked),
        )),
    subTasks: (value) =>
      value === undefined || KeptLines.#isList(value, "string"),
    target: (value) => value === undefined || KeptLines.#isTarget(value),
  };

  /** How often lines were forgotten: whoever began before that keeps none anymore. */
  static #times = 0;

  /** What to begin with, to keep lines until they are forgotten. */
  static get times(): number {
    return KeptLines.#times;
  }

  /** What was kept, by the place it was typed in, the latest last. */
  static of(userId: string): readonly (readonly [string, UnfinishedLine])[] {
    const prefix = KeptLines.#prefixOf(userId);
    return KeptLines.#names(prefix)
      .flatMap((name) => {
        const kept = KeptLines.#read(KeptLines.#get(name));
        return kept === null
          ? []
          : [{ key: name.slice(prefix.length), ...kept }];
      })
      .sort((one, other) => one.at - other.at)
      .map(({ key, line }) => [key, line]);
  }

  /** The line that is kept for a place now; null for none. */
  static at(userId: string, key: string): UnfinishedLine | null {
    const name = KeptLines.#prefixOf(userId) + key;
    return KeptLines.#read(KeptLines.#get(name))?.line ?? null;
  }

  /** Keep a line, or forget it for null. */
  static keep(userId: string, key: string, line: UnfinishedLine | null): void {
    const name = KeptLines.#prefixOf(userId) + key;
    try {
      if (line === null) {
        window.localStorage.removeItem(name);
      } else {
        // Without its files: the server drops those that no comment has within a day.
        const kept: KeptLine = {
          line: { ...line, files: undefined },
          at: Date.now(),
        };
        window.localStorage.setItem(name, JSON.stringify(kept));
      }
    } catch {
      // It still lasts as long as the page.
    }
  }

  /**
   * Be told what another tab keeps or forgets.
   * @param userId - Whose lines to follow.
   * @param listener - Told the place; what is there by then can be newer than what it is told of.
   * @returns How to stop.
   */
  static follow(userId: string, listener: (key: string) => void): () => void {
    const prefix = KeptLines.#prefixOf(userId);
    const onStorage = ({ key }: StorageEvent): void => {
      if (key?.startsWith(prefix) === true) {
        listener(key.slice(prefix.length));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }

  /** Forget them, as when signing out: for one person, or for everyone when nobody is signed in. */
  static forget(userId: string | null): void {
    KeptLines.#times += 1;
    const prefix =
      userId === null ? KeptLines.#prefix : KeptLines.#prefixOf(userId);
    for (const name of KeptLines.#names(prefix)) {
      try {
        window.localStorage.removeItem(name);
      } catch {
        return;
      }
    }
  }

  /** What the names of one person's lines begin with. */
  static #prefixOf(userId: string): string {
    return `${KeptLines.#prefix}${userId}/`;
  }

  /** The names in storage with a beginning; none where storage is refused. */
  static #names(prefix: string): readonly string[] {
    try {
      const storage = window.localStorage;
      return Array.from(
        { length: storage.length },
        (_, index) => storage.key(index) ?? "",
      ).filter((name) => name.startsWith(prefix));
    } catch {
      return [];
    }
  }

  /** What is kept under a name. */
  static #get(name: string): string | null {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  }

  /** A line that was kept; null for anything else that is found there. */
  static #read(text: string | null): KeptLine | null {
    try {
      const kept: unknown = JSON.parse(text ?? "null");
      return KeptLines.#isKept(kept) ? kept : null;
    } catch {
      return null;
    }
  }

  /** Whether something read back has every part as it was written. */
  static #isKept(kept: unknown): kept is KeptLine {
    const line = KeptLines.#isRecord(kept) ? kept["line"] : null;
    return (
      KeptLines.#isRecord(kept) &&
      typeof kept["at"] === "number" &&
      KeptLines.#isRecord(line) &&
      Object.entries(KeptLines.#parts).every(([name, isRight]) =>
        isRight(line[name]),
      )
    );
  }

  /** Whether something is what a task can have in a field. */
  static #isPick(field: string, value: unknown): boolean {
    const fields: Readonly<
      Record<string, { safeParse: (value: unknown) => { success: boolean } }>
    > = Schemas.task.shape;
    return (
      Object.hasOwn(fields, field) &&
      fields[field]?.safeParse(value).success === true
    );
  }

  /** Whether something is where a list of tasks goes. */
  static #isTarget(value: unknown): boolean {
    return (
      KeptLines.#isRecord(value) &&
      ["projectId", "sectionId", "labels"].every((field) =>
        KeptLines.#isPick(field, value[field]),
      ) &&
      (value["due"] === "today" || KeptLines.#isPick("due", value["due"]))
    );
  }

  /** Whether something is a list of one kind of value. */
  static #isList(value: unknown, type: "number" | "string"): boolean {
    return (
      Array.isArray(value) &&
      value.every((each: unknown) => typeof each === type)
    );
  }

  /** Whether something is an object with named parts. */
  static #isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
