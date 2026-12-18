/** @file Errors the HTTP layer turns into responses. */

import { AppError } from "@waymark/core";

/** Codes the API returns in `error.code`. */
export type HttpErrorCode =
  | "badRequest"
  | "unauthorized"
  | "forbidden"
  | "notFound"
  | "conflict"
  | "tooManyRequests"
  | "unavailable";

/** An expected failure with an HTTP status and a stable code. */
export class HttpError extends AppError {
  readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 502;
  readonly code: HttpErrorCode;

  /**
   * Create an HTTP error.
   * @param status - The response status.
   * @param code - A stable code clients can match.
   * @param message - What is wrong and what to do, in sentence case.
   */
  constructor(
    status: HttpError["status"],
    code: HttpErrorCode,
    message: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
