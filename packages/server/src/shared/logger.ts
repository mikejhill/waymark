/** @file A small structured logger that writes one JSON line per event to an injected stream. */

/** Where log lines go. */
export interface LineWriter {
  /** Write one chunk of text. */
  write(text: string): unknown;
}

/** Severity of a log event. */
export type LogLevel = "info" | "warn" | "error";

/** Writes structured log events. */
export class Logger {
  readonly #writer: LineWriter;
  readonly #now: () => Date;

  constructor(writer: LineWriter, now: () => Date = () => new Date()) {
    this.#writer = writer;
    this.#now = now;
  }

  /** What an error says, for a log event. */
  static textOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /** Write an event about something that went wrong. */
  failed(message: string, error: unknown): void {
    this.log("error", message, { error: Logger.textOf(error) });
  }

  /** Write one event. */
  log(
    level: LogLevel,
    message: string,
    fields: Readonly<Record<string, unknown>> = {},
  ): void {
    this.#writer.write(
      `${JSON.stringify({ time: this.#now().toISOString(), level, message, ...fields })}\n`,
    );
  }
}
