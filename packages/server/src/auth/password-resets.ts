/** @file Getting back in without the password: links that set a new one, and where they may be emailed. */

import { randomInt } from "node:crypto";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { hashSecret, newSecret } from "../shared/secret.js";
import type {
  PasswordResetRecord,
  SessionRecord,
  SqliteStore,
  UserRecord,
} from "../store/index.js";

import { Attempts, requireNoWait } from "./attempts.js";
import { requireGoodPassword } from "./password-rules.js";
import type { PasswordHasher } from "./password.js";
import { networkOf, type Place } from "./place.js";
import type { SecurityLog } from "./security-log.js";
import type { Sessions } from "./sessions.js";
import { TwoStep } from "./two-step.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long a link that was emailed, or made on the server itself, can be used. */
export const SHORT_LINK_MS = HOUR_MS;
/** How long a link from the owner can be used, who may have to pass it on first. */
const OWNER_LINK_MS = DAY_MS;
/** Emails to one account: this far apart, and this many a day, whoever asks for them. */
const EMAIL_EVERY_MS = 15 * MINUTE_MS;
const EMAILS_A_DAY = 5;
/** Everything that depends on whether the account exists comes after the answer. */
const AFTER_ANSWER_MS = 50;
const CODE_MS = 10 * MINUTE_MS;
const CODE_TRIES = 5;
const MAX_ADDRESS = 254;

/** Sends the emails that recover an account. Each resolves to whether the mail server took it. */
export interface RecoveryMail {
  /** Whether there is a mail server, and an address of this server to put in a link. */
  readonly available: boolean;
  /** Send the code that shows that an address is theirs. */
  code(to: string, code: string): Promise<boolean>;
  /** Send a link that sets a new password. */
  link(to: string, name: string, token: string): Promise<boolean>;
  /** Tell an address that it no longer gets those links. */
  replaced(to: string, name: string): Promise<boolean>;
}

/** What Security settings say about the recovery address. */
export interface RecoveryEmailStatus {
  /** Whether this server can send links by email at all. */
  readonly available: boolean;
  readonly address: string | null;
}

/** What is special about a link that somebody else made. */
interface LinkOptions {
  readonly lasts?: number;
  /** Whether using it also turns two-step sign-in off. */
  readonly endsTwoStep?: boolean;
  /** Run first, in the same transaction. */
  readonly before?: () => void;
}

/** An address that waits for its code. */
interface Pending {
  /** The session that named it: a changed password ends both. */
  readonly tokenHash: string;
  readonly address: string;
  readonly code: string;
  readonly expires: number;
  readonly tries: number;
}

/** What the resets work with. */
export interface ResetParts {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly passwords: PasswordHasher;
  readonly sessions: Sessions;
  readonly log: SecurityLog;
  readonly mail: RecoveryMail;
  /** Told what went wrong after the answer was sent. */
  readonly onError: (error: unknown) => void;
}

/** Makes and uses links that set a new password, and keeps where they are emailed. */
export class PasswordResets {
  readonly #parts: ResetParts;
  readonly #pending = new Map<string, Pending>();
  /** Requests for an email from one network, right name or not. */
  readonly #asked: Attempts;
  /** Codes sent to addresses that one account named. */
  readonly #codes: Attempts;

  constructor(parts: ResetParts) {
    this.#parts = parts;
    this.#asked = new Attempts(parts.clock, {
      free: 10,
      firstWaitMs: MINUTE_MS,
    });
    this.#codes = new Attempts(parts.clock, {
      free: 5,
      firstWaitMs: MINUTE_MS,
    });
  }

  /** Whether links can be sent by email. */
  get byEmail(): boolean {
    return this.#parts.mail.available;
  }

  /** Store a new link; returns its secret. */
  #insert(
    userId: string,
    isEmail: boolean,
    lasts: number,
    endsTwoStep = false,
  ): string {
    const { store, clock } = this.#parts;
    const token = newSecret();
    const now = clock.now();
    store.insertPasswordReset(hashSecret(token), {
      userId,
      byEmail: isEmail,
      endsTwoStep,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + lasts).toISOString(),
    });
    return token;
  }

  /**
   * Make a link for someone else, in place of every other.
   * @returns Its secret, which cannot be read back later.
   */
  make(
    userId: string,
    place: Place,
    { lasts = OWNER_LINK_MS, endsTwoStep = false, before }: LinkOptions = {},
  ): string {
    return this.#parts.log.noting(userId, "resetMade", place, () => {
      before?.();
      this.end(userId);
      return this.#insert(userId, false, lasts, endsTwoStep);
    });
  }

  /** End every link made for a user. */
  end(userId: string): void {
    const now = this.#parts.clock.now().toISOString();
    this.#parts.store.endPasswordResets(userId, now);
  }

  /**
   * Whose password a link sets.
   * @throws HttpError when it was used or is over.
   */
  whose(token: string): UserRecord {
    return this.#find(token).user;
  }

  /** A link that can be used, and whose it is. */
  #find(token: string): {
    readonly link: PasswordResetRecord;
    readonly user: UserRecord;
  } {
    const { store, clock } = this.#parts;
    const found = store.findPasswordReset(hashSecret(token));
    const user =
      found === null || found.expiresAt <= clock.now().toISOString()
        ? null
        : store.findUser({ id: found.userId });
    if (found === null || user === null) {
      throw new HttpError(
        403,
        "forbidden",
        "This link was used or has expired; ask for a new one",
      );
    }
    return { link: found, user };
  }

  /**
   * Set a new password with a link, which ends every session and every other link.
   * @returns Whose it was.
   * @throws HttpError when the link is over or the password is not acceptable.
   */
  async use(
    token: string,
    password: string,
    place: Place,
  ): Promise<UserRecord> {
    const { store, clock, passwords, sessions, log } = this.#parts;
    // Checked before the slow password hash, and again when the link is used.
    const { user, link } = this.#find(token);
    requireGoodPassword(password, user.name);
    const hash = await passwords.hash(password);
    const events = link.endsTwoStep
      ? (["passwordReset", "twoStepOff"] as const)
      : "passwordReset";
    log.noting(user.id, events, place, () => {
      const { id, passwordHash } = this.whose(token);
      store.replacePassword(id, passwordHash, hash);
      this.end(id);
      sessions.endAll(id);
      if (link.endsTwoStep) {
        new TwoStep(store, clock).disable(id);
      }
    });
    return user;
  }

  /**
   * Email a link to the account with a name, if it has an address for that. Whether it does is
   * not told, and the answer does not take longer when it does.
   * @throws HttpError when this server sends none, or after many requests.
   */
  ask(name: string, place: Place): void {
    this.#requireMail();
    const network = networkOf(place.address);
    requireNoWait(this.#asked.wait(network), "requests");
    this.#asked.open(network);
    this.#asked.close(network, true);
    setTimeout(() => {
      this.#email(name.trim(), place).catch(this.#parts.onError);
    }, AFTER_ANSWER_MS);
  }

  /** Send the link, unless enough were sent lately: anyone can ask for them. */
  async #email(name: string, place: Place): Promise<void> {
    const { store, clock, mail, log } = this.#parts;
    const user = store.findUser({ name });
    const address = user === null ? null : store.recoveryAddress(user.id);
    if (user === null || address === null || !this.#maySend(user.id)) {
      return;
    }
    // Stored first, so that a second request at the same time sends no other.
    const token = this.#insert(user.id, true, SHORT_LINK_MS);
    const hash = hashSecret(token);
    if (!(await mail.link(address, user.name, token))) {
      // A mail server that is down for a while must not use up the day's emails.
      store.deletePasswordReset(hash);
      return;
    }
    log.noting(user.id, "resetSent", place, () => {
      store.endPasswordResets(user.id, clock.now().toISOString(), hash);
    });
  }

  /** Whether an account gets another email now. */
  #maySend(userId: string): boolean {
    const now = this.#parts.clock.now().getTime();
    const age = ({ createdAt }: PasswordResetRecord): number =>
      now - new Date(createdAt).getTime();
    const today = this.#parts.store
      .passwordResets(userId)
      .filter((reset) => reset.byEmail && age(reset) < DAY_MS);
    return (
      today.length < EMAILS_A_DAY &&
      today.every((reset) => age(reset) >= EMAIL_EVERY_MS)
    );
  }

  /** Throw when this server cannot email links. */
  #requireMail(): void {
    if (!this.byEmail) {
      throw new HttpError(
        409,
        "conflict",
        "This server is not set up to send links by email",
      );
    }
  }

  /** The recovery address, and whether there can be one. */
  status(userId: string): RecoveryEmailStatus {
    return {
      available: this.byEmail,
      address: this.#parts.store.recoveryAddress(userId),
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
    this.#requireMail();
    const address = typed.trim();
    if (
      address.length > MAX_ADDRESS ||
      !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(address)
    ) {
      throw new HttpError(400, "badRequest", "That is not an email address");
    }
    requireNoWait(this.#codes.wait(userId), "requests");
    this.#codes.open(userId);
    this.#codes.close(userId, true);
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    this.#pending.set(userId, {
      tokenHash,
      address,
      code,
      expires: this.#parts.clock.now().getTime() + CODE_MS,
      tries: 0,
    });
    if (!(await this.#parts.mail.code(address, code))) {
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
      found.expires <= this.#parts.clock.now().getTime() ||
      found.tries >= CODE_TRIES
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

  /** Change the address, end the links that went to the last one, and tell it. */
  #replace(session: SessionRecord, next: string | null, place: Place): void {
    const { store, sessions, log, mail, onError } = this.#parts;
    const { userId } = session;
    const last = store.recoveryAddress(userId);
    if (last === next) {
      return;
    }
    const event = next === null ? "recoveryEmailRemoved" : "recoveryEmailSet";
    log.noting(userId, event, place, () => {
      sessions.requireStillThere(session);
      store.setRecoveryAddress(userId, next);
      this.end(userId);
    });
    if (last !== null) {
      const name = store.findUser({ id: userId })?.name ?? "";
      mail.replaced(last, name).catch(onError);
    }
  }

  /** Forget links that no longer count towards a day's emails, and old requests. */
  cleanUp(): void {
    const now = this.#parts.clock.now().getTime();
    this.#parts.store.deleteOldPasswordResets(
      new Date(now - DAY_MS).toISOString(),
    );
    for (const [userId, { expires }] of this.#pending) {
      if (expires <= now) {
        this.#pending.delete(userId);
      }
    }
    this.#asked.cleanUp();
    this.#codes.cleanUp();
  }
}
