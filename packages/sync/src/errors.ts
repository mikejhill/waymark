/** @file Errors for commands that cannot be applied. */

import { AppError } from "@waymark/core";

/** Why a command was rejected. */
export type CommandErrorCode = "notFound" | "invalid" | "forbidden";

/** A command that is valid JSON but cannot be applied to the current state. */
export class CommandError extends AppError {
  readonly code: CommandErrorCode;

  /**
   * Create a command error.
   * @param code - A stable code clients can match.
   * @param message - What is wrong, in sentence case.
   */
  constructor(code: CommandErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
