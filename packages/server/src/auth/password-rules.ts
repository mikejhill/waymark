/** @file What a new password has to be like: long, and not one that is guessed first. */

import { HttpError } from "../shared/errors.ts";

/** Tells good passwords from ones that are guessed first. */
export class PasswordRules {
  static readonly #minLength = 12;
  static readonly #maxLength = 256;
  /** Pieces that long passwords in lists of leaked ones are made of. */
  static readonly #common = [
    "password",
    "passwort",
    "passw0rd",
    "p@ssw0rd",
    "p@ssword",
    "qwerty",
    "qwertyuiop",
    "qwertz",
    "azerty",
    "asdfgh",
    "asdfghjkl",
    "zxcvbn",
    "zxcvbnm",
    "1q2w3e4r5t",
    "1q2w3e4r",
    "1qaz2wsx",
    "iloveyou",
    "welcome",
    "letmein",
    "changeme",
    "admin",
    "administrator",
    "abc",
    "abcdef",
    "trustno",
    "football",
    "baseball",
    "princess",
    "sunshine",
    "monkey",
    "dragon",
    "master",
    "superman",
    "batman",
    "starwars",
    "whatever",
    "computer",
    "internet",
    "secret",
    "default",
    "waymark",
    "test",
    "user",
    "login",
    "hello",
    "my",
    "the",
    "is",
  ] as const;

  /**
   * Throw unless a password is good enough for a new one.
   * @throws HttpError that says what to change.
   */
  static require(typed: string, name: string): void {
    // As it is hashed, and by characters rather than by how many units they are stored in.
    const password = typed.normalize("NFC");
    const { length } = Array.from(password);
    if (length < PasswordRules.#minLength) {
      throw new HttpError(
        400,
        "badRequest",
        `Use a password of at least ${String(PasswordRules.#minLength)} characters`,
      );
    }
    if (length > PasswordRules.#maxLength) {
      throw new HttpError(
        400,
        "badRequest",
        `Use a password of at most ${String(PasswordRules.#maxLength)} characters`,
      );
    }
    if (
      PasswordRules.#unguessed(password, name) < 5 ||
      PasswordRules.#variety(password) < 5
    ) {
      throw new HttpError(
        400,
        "badRequest",
        "That password is easy to guess; try a few words that do not belong together",
      );
    }
  }

  /** How many characters are left once common pieces, the name, and plain runs are taken out. */
  static #unguessed(password: string, name: string): number {
    const own = name.normalize("NFC").toLowerCase().split(/\s+/);
    const pieces = [...own, own.join(""), ...PasswordRules.#common]
      .filter((piece) => piece.length > 1)
      .sort((a, b) => b.length - a.length);
    let rest = password.toLowerCase();
    for (const piece of pieces) {
      rest = rest.replaceAll(piece, " ");
    }
    // A character that repeats the one before, or is the next one up or down, adds nothing.
    return Array.from(rest).filter((char, index, all) => {
      const step =
        (char.codePointAt(0) ?? 0) - (all[index - 1]?.codePointAt(0) ?? -9);
      return char.trim() !== "" && Math.abs(step) > 1;
    }).length;
  }

  /** How many different characters a password has. */
  static #variety(password: string): number {
    return new Set(password.toLowerCase()).size;
  }
}
