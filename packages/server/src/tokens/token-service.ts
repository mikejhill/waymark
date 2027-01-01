/** @file Personal tokens: secrets a person gives their own scripts and apps to use the API as them. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SqliteStore, TokenRecord } from "../store/index.ts";

/** Who a request is from, and what it may do. */
export interface Bearer {
  readonly userId: string;
  readonly canWrite: boolean;
}

/** Makes, lists, checks, and revokes tokens. */
export class TokenService {
  /** Marks a secret as Waymark's, so that secret scanners and people recognize it. */
  static readonly #prefix = "waymark_";
  static readonly #maxTokens = 50;
  static readonly #maxName = 60;
  static readonly #maxDays = 3650;
  /** How long a token works when nobody says. */
  static readonly #usualDays = 90;
  static readonly #dayMs = 24 * 60 * 60 * 1000;
  /** How exactly the last use is known; writing it on every request would be waste. */
  static readonly #useStepMs = 60 * 1000;

  readonly #store: SqliteStore;
  readonly #clock: Clock;

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** A user's tokens, without their secrets, oldest first. */
  list(userId: string): TokenRecord[] {
    return this.#store.tokens.of(userId);
  }

  /**
   * Make a token; returns its secret, which cannot be read back later.
   * @param userId - Whose it is.
   * @param name - What it is for; one is made up when it is empty.
   * @param access - `read` or `write`.
   * @param days - How long it works, or null to go on.
   * @throws HttpError when one of these is not usable, or there are too many tokens.
   */
  create(
    userId: string,
    name: string,
    access: string,
    days: number | null = TokenService.#usualDays,
  ): { readonly id: string; readonly secret: string } {
    const cleanName = name.trim();
    if (cleanName.length > TokenService.#maxName) {
      throw new HttpError(
        400,
        "badRequest",
        `Name the token in up to ${String(TokenService.#maxName)} characters`,
      );
    }
    if (access !== "read" && access !== "write") {
      throw new HttpError(400, "badRequest", "Access is read or write");
    }
    const others = this.list(userId);
    if (others.length >= TokenService.#maxTokens) {
      throw new HttpError(
        409,
        "conflict",
        "Revoke a token you no longer use first",
      );
    }
    if (others.some((other) => other.name === cleanName)) {
      // Two of one name could not be told apart when one is to be revoked.
      throw new HttpError(
        409,
        "conflict",
        "Another token has this name. Choose a different one",
      );
    }
    const now = this.#clock.now();
    const expiresAt = TokenService.#endAfter(now, days);
    const secret = TokenService.#newSecret();
    const id = randomUUID();
    this.#store.tokens.insert(userId, Secrets.hash(secret), {
      id,
      name: cleanName === "" ? TokenService.#freeName(others) : cleanName,
      access,
      createdAt: now.toISOString(),
      lastUsedAt: null,
      expiresAt,
    });
    return { id, secret };
  }

  /**
   * Give a token another secret: the earlier one stops working at once, and the time it lasts starts anew.
   * @returns The new secret, which cannot be read back later.
   * @throws HttpError when the user has no such token.
   */
  rotate(userId: string, id: string): string {
    const token = this.list(userId).find((each) => each.id === id);
    if (token === undefined) {
      throw new HttpError(404, "notFound", "This token is no longer there");
    }
    const now = this.#clock.now();
    const secret = TokenService.#newSecret();
    this.#store.tokens.renew(userId, Secrets.hash(secret), {
      ...token,
      createdAt: now.toISOString(),
      lastUsedAt: null,
      expiresAt:
        token.expiresAt === null
          ? null
          : new Date(
              now.getTime() +
                new Date(token.expiresAt).getTime() -
                new Date(token.createdAt).getTime(),
            ).toISOString(),
    });
    return secret;
  }

  /** Stop a token from working. */
  revoke(userId: string, id: string): void {
    this.#store.tokens.delete(userId, id);
  }

  /**
   * Who an `Authorization` header stands for.
   * @throws HttpError when it holds no working token.
   */
  authenticate(header: string | undefined): Bearer {
    const [scheme = "", secret = ""] = (header ?? "").split(" ");
    const found =
      scheme.toLowerCase() === "bearer"
        ? this.#store.tokens.find(Secrets.hash(secret))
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
    if (token.expiresAt !== null && token.expiresAt <= now.toISOString()) {
      throw new HttpError(
        401,
        "unauthorized",
        "This token has expired; make a new one in Settings, under Integrations",
      );
    }
    const last = token.lastUsedAt;
    if (
      last === null ||
      now.getTime() - new Date(last).getTime() >= TokenService.#useStepMs
    ) {
      this.#store.tokens.setUsed(token.id, now.toISOString());
    }
    return { userId, canWrite: token.access === "write" };
  }

  /** A secret nobody has yet. */
  static #newSecret(): string {
    return `${TokenService.#prefix}${Secrets.create()}`;
  }

  /** The first name of the kind "Token 2" that no other token has. */
  static #freeName(others: readonly TokenRecord[]): string {
    const taken = new Set(others.map(({ name }) => name));
    let number = 1;
    while (taken.has(`Token ${String(number)}`)) {
      number++;
    }
    return `Token ${String(number)}`;
  }

  /** When a token that lasts some days ends, or null for one that goes on. */
  static #endAfter(now: Date, days: number | null): string | null {
    if (days === null) {
      return null;
    }
    if (!Number.isInteger(days) || days < 1 || days > TokenService.#maxDays) {
      throw new HttpError(
        400,
        "badRequest",
        `A token can last from 1 to ${String(TokenService.#maxDays)} days`,
      );
    }
    return new Date(now.getTime() + days * TokenService.#dayMs).toISOString();
  }
}
