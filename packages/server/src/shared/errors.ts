/** @file Errors the HTTP layer turns into responses. */

import { AppError } from "@waymark/core";

/** Codes the API returns in `error.code`. */
export type HttpErrorCode =
  | "badRequest"
  | "unauthorized"
  | "forbidden"
  /** The account is right, but its password has to be given again for this. */
  | "confirmPassword"
  /** The second step of signing in took too long or too many tries: begin with the password. */
  | "signInAgain"
  | "notFound"
  | "conflict"
  | "tooLarge"
  | "tooManyRequests"
  | "unavailable";

/** An expected failure with an HTTP status and a stable code. */
export class HttpError extends AppError {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502;
  readonly code: HttpErrorCode;
  /** After how many seconds another try is taken, when that is known. */
  readonly retryAfter: number | null;

  /**
   * Create an HTTP error.
   * @param status - The response status.
   * @param code - A stable code clients can match.
   * @param message - What is wrong and what to do, in sentence case.
   * @param retryAfter - After how many seconds another try is taken, when that is known.
   */
  constructor(
    status: HttpError["status"],
    code: HttpErrorCode,
    message: string,
    retryAfter: number | null = null,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
