/** @file What came of a command. */

/** The outcome of one command in a batch. */
export interface CommandResult {
  readonly id: string;
  readonly status: "applied" | "rejected";
  readonly error: string | null;
}
