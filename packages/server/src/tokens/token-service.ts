/** @file Personal tokens: secrets a person gives their own scripts and apps to use the API as them. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { hashSecret, newSecret } from "../shared/secret.js";
import type { SqliteStore, TokenRecord } from "../store/index.js";

/** Marks a secret as Waymark's, so that secret scanners and people recognize it. */
const PREFIX = "waymark_";
const MAX_TOKENS = 50;
const MAX_NAME = 60;
/** How exactly the last use is known; writing it on every request would be waste. */
const USE_STEP_MS = 60 * 1000;

/** Who a request is from, and what it may do. */
export interface Bearer {
  readonly userId: string;
  readonly canWrite: boolean;
}

/** Makes, lists, checks, and revokes tokens. */
export class TokenService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** A user's tokens, without their secrets, oldest first. */
  list(userId: string): TokenRecord[] {
    return this.#store.tokens(userId);
  }

  /**
   * Make a token; returns its secret, which cannot be read back later.
   * @throws HttpError when it has no usable name or kind of access, or there are too many.
   */
  create(userId: string, name: string, access: string): string {
    const cleanName = name.trim();
    if (cleanName === "" || cleanName.length > MAX_NAME) {
      throw new HttpError(
        400,
        "badRequest",
        `Name the token in up to ${String(MAX_NAME)} characters`,
      );
    }
    if (access !== "read" && access !== "write") {
      throw new HttpError(400, "badRequest", "Access is read or write");
    }
    if (this.list(userId).length >= MAX_TOKENS) {
      throw new HttpError(
        409,
        "conflict",
        "Revoke a token you no longer use first",
      );
    }
    const secret = `${PREFIX}${newSecret()}`;
    this.#store.insertToken(userId, hashSecret(secret), {
      id: randomUUID(),
      name: cleanName,
      access,
      createdAt: this.#clock.now().toISOString(),
      lastUsedAt: null,
    });
    return secret;
  }

  /** Stop a token from working. */
  revoke(userId: string, id: string): void {
    this.#store.deleteToken(userId, id);
  }

  /**
   * Who an `Authorization` header stands for.
   * @throws HttpError when it holds no working token.
   */
  authenticate(header: string | undefined): Bearer {
    const [scheme = "", secret = ""] = (header ?? "").split(" ");
    const found =
      scheme.toLowerCase() === "bearer"
        ? this.#store.findToken(hashSecret(secret))
        : null;
    if (found === null) {
      throw new HttpError(
        401,
        "unauthorized",
        "Send a working token as Authorization: Bearer <token>",
      );
    }
    const { userId, token } = found;
    const now = this.#clock.now();
    const last = token.lastUsedAt;
    if (
      last === null ||
      now.getTime() - new Date(last).getTime() >= USE_STEP_MS
    ) {
      this.#store.setTokenUsed(token.id, now.toISOString());
    }
    return { userId, canWrite: token.access === "write" };
  }
}
