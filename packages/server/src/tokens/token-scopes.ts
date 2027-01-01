/** @file What a token can be allowed to do. More can be added: a token keeps exactly what it was given. */

import { HttpError } from "../shared/errors.ts";

/** One thing a token can be allowed to do. */
export type TokenScope =
  "tasks:read" | "tasks:write" | "projects:read" | "projects:write" | "delete";

/** Checks scopes. */
export class TokenScopes {
  /** Every scope, and what it lets a program do. */
  static readonly all: ReadonlyMap<TokenScope, string> = new Map([
    ["tasks:read", "Read tasks, comments, and files"],
    ["tasks:write", "Add and change tasks, comments, and files"],
    ["projects:read", "Read projects, sections, and labels"],
    ["projects:write", "Add and change projects, sections, and labels"],
    ["delete", "Move things to the trash"],
  ]);

  /** Whether a text is the name of a scope. */
  static isOne(name: unknown): name is TokenScope {
    return [...TokenScopes.all.keys()].some((scope) => scope === name);
  }

  /**
   * The scopes someone chose, each once and in the usual order.
   * @throws HttpError when there are none, or one is not known.
   */
  static chosen(names: unknown): TokenScope[] {
    if (!Array.isArray(names) || names.length === 0) {
      throw new HttpError(400, "badRequest", "Choose at least one scope");
    }
    if (!names.every((name) => TokenScopes.isOne(name))) {
      throw new HttpError(
        400,
        "badRequest",
        `The scopes are ${[...TokenScopes.all.keys()].join(", ")}`,
      );
    }
    return [...TokenScopes.all.keys()].filter((scope) => names.includes(scope));
  }
}
