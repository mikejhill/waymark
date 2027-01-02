/** @file Lines left unfinished, so going somewhere else and back loses nothing that was typed. */

import type { Attachment } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import type { AskedTask } from "../shared/quick-add-address.ts";
import type { ListTarget, ViewRef } from "../workspace/index.ts";
import { KeptLines } from "./kept-lines.ts";
import { TabHolds, type LineHolds } from "./line-holds.ts";
import { NewTaskKeys } from "./new-task-keys.ts";
import type { UnfinishedLine } from "./unfinished-line.ts";

/** A list being written as text: where it goes is settled when it is opened, not when it is saved. */
export interface UnfinishedText {
  /** Whether the text stands for tasks already there, or only adds some. */
  readonly kind: "edit" | "add";
  /** The name of the list. */
  readonly list: string;
  /** Null while it is as it was opened. */
  readonly text: string | null;
  readonly viewRef: ViewRef;
  readonly target: ListTarget;
  /**
   * Everything as it was when the text was opened: what others change meanwhile is not an edit,
   * and a line's `#Project` means the one it named when it was written.
   */
  readonly opened: WorkspaceState;
  readonly openedAt: Date;
}

/** A new task left unfinished in a line that is not on the screen. */
export interface LeftBehind {
  readonly key: string;
  readonly line: UnfinishedLine;
}

/** Keeps what was left in each line: new tasks on this device, and everything else until the app is closed. */
export class Drafts {
  /** A line nobody has typed in. */
  static readonly nothing: UnfinishedLine = { text: "", disabled: [] };

  readonly #lines = new Map<string, UnfinishedLine>();
  readonly #texts = new Map<string, UnfinishedText>();
  /** The lines on the screen, each as often as it is drawn. */
  readonly #shown = new Map<string, number>();
  readonly #listeners = new Set<() => void>();
  readonly #userId: string | null;
  readonly #since = KeptLines.times;
  /** The lines on the screen that were kept or forgotten elsewhere since. */
  readonly #elsewhere = new Set<string>();
  readonly #holds: LineHolds;
  /** How to say that a line is gone from the screen here. */
  readonly #releases = new Map<string, () => void>();
  /** The lines that may be on the screen of another tab, until that is known. */
  readonly #awaited = new Set<string>();
  #left: LeftBehind | null = null;
  /** The line to be opened again, until its place is on the screen. */
  #asked: string | null = null;
  readonly #askedListeners = new Set<() => void>();

  /**
   * Start with the new tasks that were left unfinished on this device.
   * @param userId - Whose they are; null keeps them only until the app is closed.
   * @param holds - Tells which are on the screen of another tab.
   */
  constructor(userId: string | null = null, holds: LineHolds = TabHolds.alone) {
    this.#userId = userId;
    this.#holds = holds;
    for (const [key, line] of userId === null ? [] : KeptLines.of(userId)) {
      if (NewTaskKeys.placeOf(key) !== null) {
        this.#lines.set(key, line);
        this.#awaitFree(key);
      }
    }
    this.#left = this.#findLeft();
  }

  /** Go on with what other tabs keep and forget, as when someone signs out there; returns how to stop. */
  follow(): () => void {
    if (this.#userId === null) {
      return () => undefined;
    }
    const stops = [
      KeptLines.follow(this.#userId, (key) => {
        if (NewTaskKeys.placeOf(key) !== null) {
          // A line on the screen stays as it is; what is typed in it next is newer.
          this.#elsewhere.add(key);
          if (!this.#shown.has(key)) {
            this.#catchUp(key);
            this.#awaitFree(key);
            this.#tell();
          }
        }
      }),
      this.#holds.follow((key) => {
        this.#awaitFree(key);
        this.#tell();
      }),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }

  /** Ask for a line to be opened again, wherever it was typed. */
  askFor(key: string): void {
    this.#asked = key;
    for (const listener of this.#askedListeners) {
      listener();
    }
  }

  /** Take what was asked for, if it belongs here; it is then no longer asked for. */
  takeAsked(isOwn: (key: string) => boolean): string | null {
    const key = this.#asked;
    if (key === null || !isOwn(key)) {
      return null;
    }
    this.#asked = null;
    return key;
  }

  /** Be told when a line is asked for; returns how to stop. */
  subscribeAsked(listener: () => void): () => void {
    this.#askedListeners.add(listener);
    return () => {
      this.#askedListeners.delete(listener);
    };
  }

  /** Have an unfinished task go on in another line; what is there already takes its place. */
  move(from: string, to: string): boolean {
    const [line, there] = [this.of(from), this.of(to)];
    if (Drafts.isEmpty(line)) {
      return false;
    }
    // First out, then in, so that storage that is full still has room for them.
    this.keep(from, Drafts.nothing);
    this.keep(to, line);
    this.keep(from, there);
    return true;
  }

  /** Be told when another new task is left behind; returns how to stop. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** The new task left behind last, or null; the same object until that changes. */
  readonly leftBehind = (): LeftBehind | null => this.#left;

  /** Say that a line is on the screen; returns how to say that it is gone. */
  show(key: string): () => void {
    if (!this.#releases.has(key)) {
      this.#releases.set(key, this.#holds.hold(key));
    }
    this.#shown.set(key, (this.#shown.get(key) ?? 0) + 1);
    this.#tell();
    return () => {
      const others = (this.#shown.get(key) ?? 0) - 1;
      if (others > 0) {
        this.#shown.set(key, others);
      } else {
        this.#shown.delete(key);
        this.#releases.get(key)?.();
        this.#releases.delete(key);
        this.#catchUp(key);
        this.#awaitFree(key);
      }
      this.#tell();
    };
  }

  /**
   * The lines for a page that was opened for adding, perhaps with something shared to go on with.
   * @param userId - Whose lines they are.
   * @param asked - What was shared; null when the page was opened as usual.
   */
  static startedWith(userId: string, asked: AskedTask | null): Drafts {
    const drafts = new Drafts(userId, TabHolds.of(userId));
    const line: UnfinishedLine = {
      text: asked?.title ?? "",
      disabled: [],
      description: asked?.description ?? "",
    };
    if (!Drafts.isEmpty(line)) {
      // What was left there waits beside it, and is pointed out.
      drafts.move(NewTaskKeys.quickAdd, NewTaskKeys.setAside(Date.now()));
      drafts.keep(NewTaskKeys.quickAdd, line);
    }
    return drafts;
  }

  /** Text for a field of one line: what was pasted on several is joined with spaces. */
  static oneLine(text: string): string {
    return text.includes("\n")
      ? text
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "")
          .join(" ")
      : text;
  }

  /** What was left in a line; empty when nothing was. */
  of(key: string): UnfinishedLine {
    return this.#lines.get(key) ?? Drafts.nothing;
  }

  /** The key of the spoken tasks to go on with: those asked for, or else the last; null when there are none. */
  spokenKey(): string | null {
    return (
      this.takeAsked((key) => NewTaskKeys.isSpoken(key)) ??
      [...this.#lines.keys()].findLast((key) => NewTaskKeys.isSpoken(key)) ??
      null
    );
  }

  /** Remember a line as it is left. */
  keep(key: string, line: UnfinishedLine): void {
    // A line says how it is when it opens too, which is not typing.
    if (JSON.stringify(line) === JSON.stringify(this.#lines.get(key))) {
      return;
    }
    // What was typed elsewhere since is not done with when this is.
    const isNewer = Drafts.isEmpty(line) && this.#isNewerKept(key);
    if (isNewer) {
      this.#elsewhere.add(key);
    } else {
      this.#elsewhere.delete(key);
    }
    // Out and in again: the one typed in last is the last.
    const wasThere = this.#lines.delete(key);
    if (!Drafts.isEmpty(line)) {
      this.#lines.set(key, line);
    } else if (!wasThere) {
      return;
    }
    if (NewTaskKeys.placeOf(key) !== null) {
      if (!isNewer) {
        this.#store(key, line);
      }
      this.#tell();
    }
  }

  /** Whether another tab kept something else for a line, which this one may not have been told yet. */
  #isNewerKept(key: string): boolean {
    const kept = this.#userId === null ? null : KeptLines.at(this.#userId, key);
    return (
      kept !== null &&
      JSON.stringify(kept) !==
        JSON.stringify({ ...this.of(key), files: undefined })
    );
  }

  /** Keep a line on this device, or forget it there when it is empty. */
  #store(key: string, line: UnfinishedLine): void {
    // After signing out, nothing of it stays on the device.
    if (this.#userId !== null && KeptLines.times === this.#since) {
      KeptLines.keep(this.#userId, key, Drafts.isEmpty(line) ? null : line);
    }
  }

  /**
   * Add a file that arrived after its line was left.
   * @returns Whether the line is still waiting, and not on the screen again or done with.
   */
  attach(key: string, file: Attachment): boolean {
    const line = this.of(key);
    if (this.#shown.has(key) || Drafts.isEmpty(line)) {
      return false;
    }
    this.keep(key, { ...line, files: [...(line.files ?? []), file] });
    return true;
  }

  /** The text left unfinished in a view, if any. */
  textOf(view: string): UnfinishedText | null {
    return this.#texts.get(view) ?? null;
  }

  /** Remember a view's text as it is written, or forget it for null. */
  keepText(view: string, text: UnfinishedText | null): void {
    if (text === null) {
      this.#texts.delete(view);
    } else {
      this.#texts.set(view, text);
    }
  }

  /** What to call an unfinished new task: its line after the places that begin it, or else what is there of it. */
  static nameOf({ text, description, subTasks }: UnfinishedLine): string {
    // Of several, the first.
    const [first = ""] = text.split("\n");
    const said = first.replace(/^(?:[#/@]\S+\s+)+/, "");
    return (
      [said, text, description, ...(subTasks ?? [])]
        .map((each) => each?.trim() ?? "")
        .find((each) => each !== "") ?? "Without a title"
    );
  }

  /** Whether nothing is typed in a line, its description, or its sub-tasks, or picked beside it. Emptying a task's own line is an edit. */
  static isEmpty(line: UnfinishedLine): boolean {
    return (
      line.opened === undefined &&
      line.text === "" &&
      (line.description ?? "") === "" &&
      Object.keys(line.picks ?? {}).length === 0 &&
      (line.files ?? []).length === 0 &&
      (line.subTasks ?? []).every((subTask) => subTask.trim() === "")
    );
  }

  /** Where the line of a task that is being edited as text is kept. */
  static taskKey(taskId: string): string {
    return `task-line/${taskId}`;
  }

  /** Take over what was kept or forgotten elsewhere, for a line that is not on the screen. */
  #catchUp(key: string): void {
    if (this.#elsewhere.delete(key) && this.#userId !== null) {
      const line = KeptLines.at(this.#userId, key);
      this.#lines.delete(key);
      if (line !== null) {
        this.#lines.set(key, line);
      }
    }
  }

  /** The unfinished new tasks, the latest last. */
  #newTasks(): readonly (readonly [string, UnfinishedLine])[] {
    return [...this.#lines].filter(
      ([key]) => NewTaskKeys.placeOf(key) !== null,
    );
  }

  /** Take a line for being typed in another tab until no tab has it on its screen. */
  #awaitFree(key: string): void {
    if (!this.#awaited.has(key)) {
      this.#awaited.add(key);
      this.#holds.whenFree(key, () => {
        this.#awaited.delete(key);
        this.#tell();
      });
    }
  }

  /** The latest new task whose line is not on a screen. */
  #findLeft(): LeftBehind | null {
    const found = this.#newTasks().findLast(
      ([key]) => !this.#shown.has(key) && !this.#awaited.has(key),
    );
    return found === undefined ? null : { key: found[0], line: found[1] };
  }

  /** Tell who listens, if another new task is left behind now. */
  #tell(): void {
    const left = this.#findLeft();
    if (left?.key !== this.#left?.key || left?.line !== this.#left?.line) {
      this.#left = left;
      for (const listener of this.#listeners) {
        listener();
      }
    }
  }
}
