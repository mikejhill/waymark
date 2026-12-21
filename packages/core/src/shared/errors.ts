/** @file Error hierarchy for expected failures in the domain core. */

/** Base class for every expected Waymark failure. */
export class AppError extends Error {
  /** Name the subclass so logs and stack traces identify the failure. */
  override get name(): string {
    return this.constructor.name;
  }
}

/** A query could not be parsed; the problem is what stands from `position` up to `end`. */
export class QueryError extends AppError {
  readonly position: number;
  readonly end: number;

  /**
   * Create a query error.
   * @param message - What is wrong, in sentence case.
   * @param position - Character offset in the query where the problem starts.
   * @param end - Offset after its last character; the same as `position` when something is missing there.
   */
  constructor(message: string, position: number, end = position) {
    super(message);
    this.position = position;
    this.end = end;
  }
}

/** A value had the wrong shape or range. */
export class ValidationError extends AppError {}
