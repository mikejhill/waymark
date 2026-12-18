/** @file Error hierarchy for expected failures in the domain core. */

/** Base class for every expected Waymark failure. */
export class AppError extends Error {
  /** Name the subclass so logs and stack traces identify the failure. */
  override get name(): string {
    return this.constructor.name;
  }
}

/** A query could not be parsed; `position` is the character offset of the problem. */
export class QueryError extends AppError {
  readonly position: number;

  /**
   * Create a query error.
   * @param message - What is wrong, in sentence case.
   * @param position - Character offset in the query where the problem starts.
   */
  constructor(message: string, position: number) {
    super(message);
    this.position = position;
  }
}

/** A value had the wrong shape or range. */
export class ValidationError extends AppError {}
