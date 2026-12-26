/** @file The open task in the browser's history and in the address. */

/** The task a history entry was made for, and which opening of the details made it. */
interface TaskEntry {
  readonly taskId: string;
  readonly opening: number;
}

/** Reads and marks the entries of the browser's history, so that Back closes the open task. */
export class TaskEntries {
  /** The key on a history entry that names the task open there. */
  static readonly #task = "waymarkTask";
  /** The key on a task's entry that says which opening of the details made it. */
  static readonly #opening = "waymarkOpening";
  /** The key on a history entry Waymark has seen, which a link just followed does not have yet. */
  static readonly #seen = "waymarkSeen";

  /** The task the current history entry was made for, if any. */
  static current(): TaskEntry | null {
    const entry: unknown = window.history.state;
    if (typeof entry !== "object" || entry === null) {
      return null;
    }
    const taskId: unknown = Reflect.get(entry, TaskEntries.#task);
    const opening: unknown = Reflect.get(entry, TaskEntries.#opening);
    return typeof taskId === "string" && typeof opening === "number"
      ? { taskId, opening }
      : null;
  }

  /** Have the current history entry name the open task: a new one, unless this one names a task already. */
  static keep({ taskId, opening }: TaskEntry): void {
    const onEntry = TaskEntries.current();
    const entry = {
      [TaskEntries.#task]: taskId,
      [TaskEntries.#opening]: opening,
    };
    if (onEntry === null) {
      TaskEntries.see();
      window.history.pushState(entry, "");
    } else if (onEntry.opening !== opening || onEntry.taskId !== taskId) {
      window.history.replaceState(entry, "");
    }
  }

  /** Whether the current history entry is one a link just made, with nothing on it. */
  static isNew(): boolean {
    return window.history.state === null;
  }

  /** Mark the current history entry as seen, so that coming back to it is told from a new link. */
  static see(): void {
    if (TaskEntries.isNew()) {
      window.history.replaceState({ [TaskEntries.#seen]: true }, "");
    }
  }

  /** The task a pressed notification named in the address, if any. */
  static fromAddress(): string | null {
    return new URLSearchParams(window.location.search).get("task");
  }

  /** The task id in a service worker's message, or null for any other message. */
  static inMessage(data: unknown): string | null {
    return typeof data === "object" &&
      data !== null &&
      "openTask" in data &&
      typeof data.openTask === "string"
      ? data.openTask
      : null;
  }
}
