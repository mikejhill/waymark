/** @file What the search knows things by, also once they are closed. */

/** Names what can be found. */
export class FindKeys {
  /** The key of a task. */
  static ofTask(id: string): string {
    return `task/${id}`;
  }
}
