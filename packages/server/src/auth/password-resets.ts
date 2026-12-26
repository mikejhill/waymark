/** @file Getting back in without the password: links that set a new one, and where they may be emailed. */

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type {
  PasswordResetRecord,
  SqliteStore,
  UserRecord,
} from "../store/index.ts";
import { Attempts } from "./attempts.ts";
import { PasswordRules } from "./password-rules.ts";
import type { PasswordHasher } from "./password.ts";
import { Networks, type Place } from "./place.ts";
import type { SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";
import { TwoStep } from "./two-step.ts";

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
  static readonly #minuteMs = 60 * 1000;
  static readonly #hourMs = 60 * PasswordResets.#minuteMs;
  static readonly #dayMs = 24 * PasswordResets.#hourMs;
  /** How long a link that was emailed, or made on the server itself, can be used. */
  static readonly shortLinkMs = PasswordResets.#hourMs;
  /** How long a link from the owner can be used, who may have to pass it on first. */
  static readonly #ownerLinkMs = PasswordResets.#dayMs;
  /** Emails to one account: this far apart, and this many a day, whoever asks for them. */
  static readonly #emailEveryMs = 15 * PasswordResets.#minuteMs;
  static readonly #emailsADay = 5;
  /** Everything that depends on whether the account exists comes after the answer. */
  static readonly #afterAnswerMs = 50;

  readonly #parts: ResetParts;
  /** Requests for an email from one network, right name or not. */
  readonly #asked: Attempts;

  constructor(parts: ResetParts) {
    this.#parts = parts;
    this.#asked = new Attempts(parts.clock, {
      free: 10,
      firstWaitMs: PasswordResets.#minuteMs,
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
    const token = Secrets.create();
    const now = clock.now();
    store.resets.insert(Secrets.hash(token), {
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
    {
      lasts = PasswordResets.#ownerLinkMs,
      endsTwoStep = false,
      before,
    }: LinkOptions = {},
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
    this.#parts.store.resets.end(userId, now);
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
    const found = store.resets.find(Secrets.hash(token));
    const user =
      found === null || found.expiresAt <= clock.now().toISOString()
        ? null
        : store.users.find({ id: found.userId });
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
    PasswordRules.require(password, user.name);
    const hash = await passwords.hash(password);
    const events = link.endsTwoStep
      ? (["passwordReset", "twoStepOff"] as const)
      : "passwordReset";
    log.noting(user.id, events, place, () => {
      const { id, passwordHash } = this.whose(token);
      store.users.replacePassword(id, passwordHash, hash);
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
    this.requireMail();
    const network = Networks.networkOf(place.address);
    Attempts.requireNoWait(this.#asked.wait(network), "requests");
    this.#asked.open(network);
    this.#asked.close(network, true);
    setTimeout(() => {
      this.#email(name.trim(), place).catch(this.#parts.onError);
    }, PasswordResets.#afterAnswerMs);
  }

  /** Send the link, unless enough were sent lately: anyone can ask for them. */
  async #email(name: string, place: Place): Promise<void> {
    const { store, clock, mail, log } = this.#parts;
    const user = store.users.find({ name });
    const address = user === null ? null : store.resets.address(user.id);
    if (user === null || address === null || !this.#maySend(user.id)) {
      return;
    }
    // Stored first, so that a second request at the same time sends no other.
    const token = this.#insert(user.id, true, PasswordResets.shortLinkMs);
    const hash = Secrets.hash(token);
    if (!(await mail.link(address, user.name, token))) {
      // A mail server that is down for a while must not use up the day's emails.
      store.resets.delete(hash);
      return;
    }
    log.noting(user.id, "resetSent", place, () => {
      store.resets.end(user.id, clock.now().toISOString(), hash);
    });
  }

  /** Whether an account gets another email now. */
  #maySend(userId: string): boolean {
    const now = this.#parts.clock.now().getTime();
    const age = ({ createdAt }: PasswordResetRecord): number =>
      now - new Date(createdAt).getTime();
    const today = this.#parts.store.resets
      .of(userId)
      .filter((reset) => reset.byEmail && age(reset) < PasswordResets.#dayMs);
    return (
      today.length < PasswordResets.#emailsADay &&
      today.every((reset) => age(reset) >= PasswordResets.#emailEveryMs)
    );
  }

  /** Throw when this server cannot email links. */
  requireMail(): void {
    if (!this.byEmail) {
      throw new HttpError(
        409,
        "conflict",
        "This server is not set up to send links by email",
      );
    }
  }

  /** Forget links that no longer count towards a day's emails, and old requests. */
  cleanUp(): void {
    const now = this.#parts.clock.now().getTime();
    this.#parts.store.resets.deleteOld(
      new Date(now - PasswordResets.#dayMs).toISOString(),
    );
    this.#asked.cleanUp();
  }
}
