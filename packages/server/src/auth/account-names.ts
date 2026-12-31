/** @file What an account can be called. */

import { HttpError } from "../shared/errors.ts";

/** Checks the names of accounts. */
export class AccountNames {
  /** The most characters a name can have. */
  static readonly max = 60;

  /**
   * A name as it is kept.
   * @throws HttpError when it is empty or too long.
   */
  static accept(name: string): string {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed.length > AccountNames.max) {
      throw new HttpError(
        400,
        "badRequest",
        `Enter a name of 1 to ${String(AccountNames.max)} characters`,
      );
    }
    return trimmed;
  }
}
