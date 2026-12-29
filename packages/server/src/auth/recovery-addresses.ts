/** @file Where links that set a new password may be emailed. */

import { randomInt } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { MailAddress } from "../shared/mail-address.ts";
import type { SessionRecord, SqliteStore } from "../store/index.ts";
import { Attempts } from "./attempts.ts";
import type {
  PasswordResets,
  RecoveryEmailStatus,
  RecoveryMail,
} from "./password-resets.ts";
import type { Place } from "./place.ts";
import type { SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";

/** An address that waits for its code. */
interface Pending {
  /** The session that named it: a changed password ends both. */
  readonly tokenHash: string;
  readonly address: string;
  readonly code: string;
  readonly expires: number;
  readonly tries: number;
}

/** What recovery addresses work with. */
export interface RecoveryAddressesDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly log: SecurityLog;
  readonly sessions: Sessions;
  readonly mail: RecoveryMail;
  readonly resets: PasswordResets;
  /** Told what went wrong after a request was answered. */
  readonly onError: (error: unknown) => void;
}

/** Keeps the address of each account that gets password links, once a code showed that it is theirs. */
export class RecoveryAddresses {
  static readonly #minuteMs = 60 * 1000;
  static readonly #codeMs = 10 * RecoveryAddresses.#minuteMs;
  static readonly #codeTries = 5;
  static readonly #maxAddress = 254;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #log: SecurityLog;
  readonly #sessions: Sessions;
  readonly #mail: RecoveryMail;
  readonly #resets: PasswordResets;
  readonly #onError: (error: unknown) => void;
  readonly #pending = new Map<string, Pending>();
  /** Codes sent to addresses that one account named. */
  readonly #codes: Attempts;

  constructor({
    store,
    clock,
    log,
    sessions,
    mail,
    resets,
    onError,
  }: RecoveryAddressesDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#log = log;
    this.#sessions = sessions;
    this.#mail = mail;
    this.#resets = resets;
    this.#onError = onError;
    this.#codes = new Attempts(clock, {
      free: 5,
      firstWaitMs: RecoveryAddresses.#minuteMs,
    });
  }

  /** The recovery address, and whether there can be one. */
  status(userId: string): RecoveryEmailStatus {
    return {
      available: this.#mail.available,
      address: this.#store.resets.address(userId),
    };
  }

  /**
   * Send a code to an address. Nothing changes until it comes back.
   * @throws HttpError when it is no address, or the mail server refuses.
   */
  async propose(
    { userId, tokenHash }: SessionRecord,
    typed: string,
  ): Promise<void> {
    this.#resets.requireMail();
    const address = typed.trim();
    if (
      address.length > RecoveryAddresses.#maxAddress ||
      !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(address) ||
      !MailAddress.isPlain(address)
    ) {
      throw new HttpError(400, "badRequest", "That is not an email address");
    }
    Attempts.requireNoWait(this.#codes.wait(userId), "requests");
    this.#codes.open(userId);
    this.#codes.close(userId, true);
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    this.#pending.set(userId, {
      tokenHash,
      address,
      code,
      expires: this.#clock.now().getTime() + RecoveryAddresses.#codeMs,
      tries: 0,
    });
    if (!(await this.#mail.code(address, code))) {
      throw new HttpError(
        502,
        "unavailable",
        "The mail server did not accept the message; the server log says why",
      );
    }
  }

  /**
   * Take the code that was sent, and use its address from now on.
   * @returns The address.
   * @throws HttpError when it is wrong or too late.
   */
  accept(session: SessionRecord, typed: string, place: Place): string {
    const { userId, tokenHash } = session;
    const found = this.#pending.get(userId);
    if (
      found?.tokenHash !== tokenHash ||
      found.expires <= this.#clock.now().getTime() ||
      found.tries >= RecoveryAddresses.#codeTries
    ) {
      throw new HttpError(
        409,
        "conflict",
        "That took too long or too many tries; send a new code",
      );
    }
    this.#pending.set(userId, { ...found, tries: found.tries + 1 });
    if (typed.replaceAll(/\D/g, "") !== found.code) {
      throw new HttpError(400, "badRequest", "That code is not right");
    }
    this.#replace(session, found.address, place);
    this.#pending.delete(userId);
    return found.address;
  }

  /** Send no more links by email. */
  forget(session: SessionRecord, place: Place): void {
    this.#pending.delete(session.userId);
    this.#replace(session, null, place);
  }

  /** Forget codes that nobody can use any more, and old requests. */
  cleanUp(): void {
    const now = this.#clock.now().getTime();
    for (const [userId, { expires }] of this.#pending) {
      if (expires <= now) {
        this.#pending.delete(userId);
      }
    }
    this.#codes.cleanUp();
  }

  /** Change the address, end the links that went to the last one, and tell it. */
  #replace(session: SessionRecord, next: string | null, place: Place): void {
    const { userId } = session;
    const last = this.#store.resets.address(userId);
    if (last === next) {
      return;
    }
    const event = next === null ? "recoveryEmailRemoved" : "recoveryEmailSet";
    this.#log.noting(userId, event, place, () => {
      this.#sessions.requireStillThere(session);
      this.#store.resets.setAddress(userId, next);
      this.#resets.end(userId);
    });
    if (last !== null) {
      const name = this.#store.users.find({ id: userId })?.name ?? "";
      this.#mail.replaced(last, name).catch(this.#onError);
    }
  }
}
