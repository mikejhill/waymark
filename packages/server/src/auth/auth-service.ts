/** @file Accounts and how people prove who they are: setup, invites, sign-in, and changing the password. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { hashSecret } from "../shared/secret.js";
import type {
  SecurityEventRecord,
  SessionRecord,
  SqliteStore,
  UserRecord,
} from "../store/index.js";

import { Attempts, requireNoWait } from "./attempts.js";
import { requireGoodPassword } from "./password-rules.js";
import { PasswordHasher } from "./password.js";
import {
  PasswordResets,
  type RecoveryEmailStatus,
  type RecoveryMail,
} from "./password-resets.js";
import { networkOf, type Place } from "./place.js";
import {
  SecurityLog,
  type SecurityEvent,
  type SendAlert,
} from "./security-log.js";
import { Sessions, type Device, type SessionToken } from "./sessions.js";
import {
  isRecoveryCode,
  TwoStep,
  type TwoStepSetup,
  type TwoStepStatus,
} from "./two-step.js";

/** A signed-in user's public details. */
export interface SessionUser {
  readonly id: string;
  readonly name: string;
  /** True for the account that set the server up. */
  readonly owner: boolean;
}

/** A new session: the token goes in a cookie, and is stored only as a hash. */
export interface NewSession extends SessionToken {
  readonly user: SessionUser;
}

/** A session in use, and whose it is. */
export interface SignedIn {
  readonly user: SessionUser;
  readonly session: SessionRecord;
}

/** The right password for an account that also asks for a code: what to send the code with. */
export interface CodeNeeded {
  readonly challenge: string;
}

/** What an account's Security page shows. */
export interface SecurityReport {
  readonly twoStep: TwoStepStatus;
  readonly recoveryEmail: RecoveryEmailStatus;
  readonly devices: readonly Device[];
  readonly events: readonly SecurityEventRecord[];
}

/** Called inside the transaction that creates a user, to seed their workspace. */
export type UserInitializer = (userId: string) => void;

/** What the service is told about the server it runs in. */
export interface AuthOptions {
  readonly initialize: UserInitializer;
  /** Whether browsers reach this server over HTTPS only. */
  readonly overHttps: boolean;
  readonly sendAlert: SendAlert;
  readonly recoveryMail: RecoveryMail;
  /** Told what went wrong after a request was answered. */
  readonly onError: (error: unknown) => void;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

/** What a session tells the client about its user. */
function sessionUser({ id, name, owner }: UserRecord): SessionUser {
  return { id, name, owner };
}

/** Accounts, sign-in, and sessions for one instance. */
export class AuthService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #initialize: UserInitializer;
  readonly #passwords = new PasswordHasher();
  readonly #sessions: Sessions;
  readonly #log: SecurityLog;
  readonly #twoStep: TwoStep;
  readonly #resets: PasswordResets;
  /** Wrong passwords for one name from one network: a person mistyping, or a simple attack. */
  readonly #byPair: Attempts;
  /** Wrong passwords from one network for any name: one password tried on everybody. */
  readonly #byNetwork: Attempts;
  /** Wrong passwords for one name from anywhere: many machines against one account. */
  readonly #byName: Attempts;
  /** Wrong passwords given in a session that is signed in. */
  readonly #bySession: Attempts;
  /** Wrong codes for one account, from someone who has its password. */
  readonly #byCode: Attempts;

  constructor(store: SqliteStore, clock: Clock, options: AuthOptions) {
    this.#store = store;
    this.#clock = clock;
    this.#initialize = options.initialize;
    this.#sessions = new Sessions(store, clock, options.overHttps);
    this.#log = new SecurityLog(store, clock, options.sendAlert);
    this.#twoStep = new TwoStep(store, clock);
    this.#resets = new PasswordResets({
      store,
      clock,
      passwords: this.#passwords,
      sessions: this.#sessions,
      log: this.#log,
      mail: options.recoveryMail,
      onError: options.onError,
    });
    this.#byCode = new Attempts(clock, {
      free: 5,
      firstWaitMs: 30 * SECOND_MS,
    });
    this.#byPair = new Attempts(clock, {
      free: 5,
      firstWaitMs: 30 * SECOND_MS,
    });
    this.#byNetwork = new Attempts(clock, { free: 30, firstWaitMs: MINUTE_MS });
    this.#byName = new Attempts(clock, { free: 50, firstWaitMs: MINUTE_MS });
    this.#bySession = new Attempts(clock, {
      free: 5,
      firstWaitMs: 30 * SECOND_MS,
    });
  }

  /** True until the first user (the owner) exists. */
  setupRequired(): boolean {
    return this.#store.countUsers() === 0;
  }

  /**
   * Create the owner account and sign in. Only allowed while no user exists.
   * @throws HttpError when setup is already done or the details are not acceptable.
   */
  async setup(
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession> {
    // Checked before the slow password hash, and again when the account is made.
    this.#requireSetup();
    const user = await this.#newUser(name, password, true);
    return this.#begin(user, place, "accountMade", () => {
      this.#requireSetup();
      this.#store.insertUser(user);
      this.#initialize(user.id);
    });
  }

  /** Throw unless the server still has no account. */
  #requireSetup(): void {
    if (!this.setupRequired()) {
      throw new HttpError(
        409,
        "conflict",
        "This server already has an owner; sign in instead",
      );
    }
  }

  /**
   * Create an account with an invite, which is then used up, and sign in.
   * @throws HttpError when the invite is not valid, the name is taken, or the details are not acceptable.
   */
  async join(
    invite: string,
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession> {
    const hash = hashSecret(invite);
    // Checked before the slow password hash, and again when the invite is used.
    this.#requireInvite(hash);
    const user = await this.#newUser(name, password, false);
    return this.#begin(user, place, "accountMade", () => {
      this.#requireInvite(hash);
      if (this.#store.findUser({ name: user.name }) !== null) {
        throw new HttpError(
          409,
          "conflict",
          "Someone here already has that name; choose another",
        );
      }
      this.#store.deleteInvite(hash);
      this.#store.insertUser(user);
      this.#initialize(user.id);
    });
  }

  /** Throw unless the invite can be used now. */
  #requireInvite(hash: string): void {
    if (!this.#store.hasInvite(hash, this.#clock.now().toISOString())) {
      throw new HttpError(
        403,
        "forbidden",
        "This invite was used or has expired; ask for a new one",
      );
    }
  }

  /** Check a new account's details and build its record. */
  async #newUser(
    name: string,
    password: string,
    owner: boolean,
  ): Promise<UserRecord> {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed.length > 60) {
      throw new HttpError(
        400,
        "badRequest",
        "Enter a name of 1 to 60 characters",
      );
    }
    requireGoodPassword(password, trimmed);
    return {
      id: randomUUID(),
      name: trimmed,
      passwordHash: await this.#passwords.hash(password),
      createdAt: this.#clock.now().toISOString(),
      rev: 0,
      owner,
    };
  }

  /**
   * Check a name and password, and start a session unless the account also asks for a code.
   * @throws HttpError when the details are wrong or there were too many recent failures.
   */
  async signIn(
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession | CodeNeeded> {
    // Names are at most 60 characters, so a longer one only takes up room.
    const account = name.trim().toLowerCase().slice(0, 60);
    const network = networkOf(place.address);
    const pair = `${account}|${network}`;
    const known = this.#store.findUser({ name: name.trim() });
    requireNoWait(
      Math.max(
        this.#byPair.wait(pair),
        this.#byNetwork.wait(network),
        // Not where the account is in use, or a stranger's guesses would keep its owner out.
        known !== null && this.#isFamiliar(known.id, network)
          ? 0
          : this.#byName.wait(account),
      ),
    );
    const counted = [
      [this.#byPair, pair],
      [this.#byNetwork, network],
      [this.#byName, account],
    ] as const;
    const user = await this.#guess(counted, { name: name.trim() }, password);
    if (user === null) {
      const mustWait = counted.some(
        ([attempts, key]) => attempts.wait(key) > 0,
      );
      if (mustWait && known !== null) {
        this.#log.record(known.id, "guessed", place);
      }
      throw new HttpError(
        401,
        "unauthorized",
        "The name or password is not right",
      );
    }
    this.#byPair.clear(pair);
    return this.#twoStep.status(user.id).on
      ? { challenge: this.#twoStep.challenge(user) }
      : this.#begin(user, place, "signedIn");
  }

  /**
   * Finish signing in with a code from the authenticator app, or a recovery code.
   * @throws HttpError when it is wrong, there were too many wrong ones, or it is too late.
   */
  signInWithCode(challenge: string, code: string, place: Place): NewSession {
    const answering = this.#twoStep.answering(challenge);
    if (answering === null) {
      throw new HttpError(
        401,
        "signInAgain",
        "That took too long or too many tries; enter your password again",
      );
    }
    const { user, confirmedAt } = answering;
    // Not for recovery codes, which nobody can guess: whoever has the password would keep the owner out.
    if (!isRecoveryCode(code)) {
      requireNoWait(this.#byCode.wait(user.id));
    }
    const right = this.#twoStep.check(user.id, code);
    if (right === null) {
      this.#byCode.open(user.id);
      this.#byCode.close(user.id, true);
      this.#log.record(user.id, "codeWrong", place);
      throw new HttpError(401, "unauthorized", "That code is not right");
    }
    const session = this.#begin(
      user,
      place,
      right.kind === "recovery" ? "recoveryUsed" : "signedIn",
      right.use,
      confirmedAt,
    );
    this.#twoStep.finish(challenge);
    this.#byCode.clear(user.id);
    return session;
  }

  /** Check a password as a guess that counts, unless it is right or could not be checked. */
  async #guess(
    counted: readonly (readonly [Attempts, string])[],
    by: { id: string } | { name: string },
    password: string,
  ): Promise<UserRecord | null> {
    let isWrong = false;
    for (const [attempts, key] of counted) {
      attempts.open(key);
    }
    try {
      const user = await this.#withPassword(by, password);
      isWrong = user === null;
      return user;
    } finally {
      for (const [attempts, key] of counted) {
        attempts.close(key, isWrong);
      }
    }
  }

  /** Whether a user is signed in somewhere on a network. */
  #isFamiliar(userId: string, network: string): boolean {
    return this.#store
      .sessions(userId, this.#clock.now().toISOString())
      .some(({ address }) => networkOf(address) === network);
  }

  /** The user with this password, or null. An old hash is replaced on the way. */
  async #withPassword(
    by: { id: string } | { name: string },
    password: string,
  ): Promise<UserRecord | null> {
    const before = this.#store.findUser(by);
    const right = await this.#passwords.verify(
      password,
      before?.passwordHash ?? null,
    );
    if (before === null || !right) {
      return null;
    }
    // The password may have been changed while it was checked, or while it was hashed again.
    return (await this.#isKept(before, password))
      ? this.#store.findUser({ id: before.id })
      : this.#withPassword(by, password);
  }

  /** Bring a hash up to date; returns whether it was still the user's until then. */
  async #isKept(
    { id, passwordHash }: UserRecord,
    password: string,
  ): Promise<boolean> {
    return this.#store.replacePassword(
      id,
      passwordHash,
      this.#passwords.isOutdated(passwordHash)
        ? await this.#passwords.hash(password)
        : passwordHash,
    );
  }

  /** Start a session and note it, after what has to happen before it, or do none of it. */
  #begin(
    user: UserRecord,
    place: Place,
    event: "accountMade" | "signedIn" | "recoveryUsed",
    before?: () => void,
    confirmedAt?: Date,
  ): NewSession {
    return this.#log.noting(user.id, event, place, () => {
      before?.();
      return {
        ...this.#sessions.begin(user.id, place, confirmedAt),
        user: sessionUser(user),
      };
    });
  }

  /** Whose session a token is, or null when it is unknown or expired. */
  authenticate(token: string | undefined, place: Place): SignedIn | null {
    const session = this.#sessions.find(token, place);
    const user =
      session === null ? null : this.#store.findUser({ id: session.userId });
    return session === null || user === null
      ? null
      : { user: sessionUser(user), session };
  }

  /** End the session of the device that asks. */
  signOut(token: string | undefined): void {
    if (token !== undefined) {
      this.#sessions.signOut(token);
    }
  }

  /** What the account's Security page shows. */
  report({ user, session }: SignedIn): SecurityReport {
    return {
      twoStep: this.#twoStep.status(user.id),
      recoveryEmail: this.#resets.status(user.id),
      devices: this.#sessions.list(session),
      events: this.#log.list(user.id),
    };
  }

  /**
   * Do something that gives lasting access or changes how the account is protected, and note it,
   * or do neither. Does nothing when the session ended while the request was read.
   * @param work - Must not begin a transaction of its own.
   */
  noting<T>(
    { user, session }: SignedIn,
    event: SecurityEvent,
    place: Place,
    work: () => T,
  ): T {
    return this.#log.noting(user.id, event, place, () => {
      this.#sessions.requireStillThere(session);
      return work();
    });
  }

  /**
   * Take the password again, before a step that needs it.
   * @returns The hash it fits.
   * @throws HttpError when it is wrong, or there were too many wrong ones.
   */
  async confirm(
    { user, session }: SignedIn,
    password: string,
  ): Promise<string> {
    requireNoWait(this.#bySession.wait(session.id));
    const counted = [[this.#bySession, session.id]] as const;
    const found = await this.#guess(counted, { id: user.id }, password);
    if (found === null) {
      // Not 401, which would mean that the session is over.
      throw new HttpError(403, "forbidden", "That is not your password");
    }
    this.#bySession.clear(session.id);
    this.#sessions.confirm(session.id);
    return found.passwordHash;
  }

  /**
   * Throw unless the password was given lately in this session.
   * @throws HttpError with a code that makes the app ask for it.
   */
  requireConfirmed({ session }: SignedIn): void {
    if (!this.#sessions.isConfirmed(session)) {
      throw new HttpError(
        403,
        "confirmPassword",
        "Enter your password to go on",
      );
    }
  }

  /**
   * Change the password, and sign out everywhere else.
   * @returns The session to go on with, and how many others ended.
   * @throws HttpError when the current one is wrong or the new one is not acceptable.
   */
  async changePassword(
    signedIn: SignedIn,
    current: string,
    next: string,
    place: Place,
  ): Promise<NewSession & { readonly ended: number }> {
    const { user, session } = signedIn;
    const before = await this.confirm(signedIn, current);
    if (next.normalize("NFC") === current.normalize("NFC")) {
      throw new HttpError(
        400,
        "badRequest",
        "The new password is the same as the current one",
      );
    }
    requireGoodPassword(next, user.name);
    const hash = await this.#passwords.hash(next);
    return this.#log.noting(user.id, "passwordChanged", place, () => {
      if (!this.#store.replacePassword(user.id, before, hash)) {
        throw new HttpError(
          409,
          "conflict",
          "The password was changed somewhere else just now",
        );
      }
      this.#sessions.requireStillThere(session);
      this.#resets.end(user.id);
      return { ...this.#sessions.endOthers(session), user };
    });
  }

  /** Make a secret for an authenticator app, which `turnOnTwoStep` then puts to use. */
  startTwoStep({ user, session }: SignedIn): TwoStepSetup {
    return this.#store.transaction(() => {
      this.#sessions.requireStillThere(session);
      return this.#twoStep.start(user.id, user.name);
    });
  }

  /** Ask for a code from now on; returns the recovery codes. */
  turnOnTwoStep(signedIn: SignedIn, code: string, place: Place): string[] {
    return this.noting(signedIn, "twoStepOn", place, () =>
      this.#twoStep.enable(signedIn.user.id, code),
    );
  }

  /** Replace the recovery codes; returns the new ones. */
  renewRecoveryCodes(signedIn: SignedIn, place: Place): string[] {
    const { user } = signedIn;
    if (!this.#twoStep.status(user.id).on) {
      throw new HttpError(409, "conflict", "Two-step sign-in is off");
    }
    return this.noting(signedIn, "codesMade", place, () =>
      this.#twoStep.renewCodes(user.id),
    );
  }

  /**
   * Stop asking for a code, for one's own account or, as the owner, for someone who lost theirs.
   * @throws HttpError when it is someone else's and the user is not the owner.
   */
  turnOffTwoStep(
    { user, session }: SignedIn,
    userId: string,
    place: Place,
  ): void {
    if (userId !== user.id && !user.owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can do that for someone else",
      );
    }
    if (!this.#twoStep.status(userId).on) {
      throw new HttpError(409, "conflict", "Two-step sign-in is off already");
    }
    this.#log.noting(userId, "twoStepOff", place, () => {
      this.#sessions.requireStillThere(session);
      this.#twoStep.disable(userId);
    });
  }

  /** Whether people can get a link that sets a new password by email. */
  get resetsByEmail(): boolean {
    return this.#resets.byEmail;
  }

  /** Email a link that sets a new password, if the name has an address for it; does not tell. */
  askForReset(name: string, place: Place): void {
    this.#resets.ask(name, place);
  }

  /**
   * The name of the account whose password a link sets.
   * @throws HttpError when the link was used or is over.
   */
  resetName(token: string): string {
    return this.#resets.whose(token).name;
  }

  /**
   * Set a new password with a link. Signing in with it is up to the person, code and all.
   * @throws HttpError when the link is over or the password is not acceptable.
   */
  async resetPassword(
    token: string,
    password: string,
    place: Place,
  ): Promise<void> {
    const { name } = await this.#resets.use(token, password, place);
    // Whoever forgot a password has tried a few.
    const account = name.toLowerCase();
    this.#byName.clear(account);
    this.#byPair.clear(`${account}|${networkOf(place.address)}`);
  }

  /**
   * As the owner, make a link that sets a new password for someone else.
   * @returns Its secret, which cannot be read back later.
   * @throws HttpError when the user is not the owner, or names themselves or nobody.
   */
  makeReset(
    { user, session }: SignedIn,
    personId: string,
    place: Place,
  ): string {
    if (!user.owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can do that for someone else",
      );
    }
    if (personId === user.id) {
      throw new HttpError(
        400,
        "badRequest",
        "Change your own password under Security",
      );
    }
    if (this.#store.findUser({ id: personId }) === null) {
      throw new HttpError(404, "notFound", "No such person");
    }
    return this.#resets.make(personId, place, {
      before: () => {
        this.#sessions.requireStillThere(session);
      },
    });
  }

  /** Send a code to an address that is to get links that set a new password. */
  proposeRecoveryEmail({ session }: SignedIn, address: string): Promise<void> {
    return this.#resets.propose(session, address);
  }

  /** Take that code; returns the address, which is in use from now on. */
  acceptRecoveryEmail(
    { session }: SignedIn,
    code: string,
    place: Place,
  ): string {
    return this.#resets.accept(session, code, place);
  }

  /** Send no more links by email. */
  removeRecoveryEmail({ session }: SignedIn, place: Place): void {
    this.#resets.forget(session, place);
  }

  /** Sign another device out. */
  endDevice({ user }: SignedIn, id: string): void {
    // Its own name, not that of the one that ended it, is what the list has to say.
    const place = this.#sessions.placeOf(user.id, id);
    this.#log.noting(user.id, "deviceEnded", place, () => {
      this.#sessions.end(user.id, id);
    });
  }

  /** Sign out everywhere but here; returns the session to go on with. */
  endOthers(
    { user, session }: SignedIn,
    place: Place,
  ): NewSession & { readonly ended: number } {
    return this.#log.noting(user.id, "othersEnded", place, () => ({
      ...this.#sessions.endOthers(session),
      user,
    }));
  }

  /** Remove expired sessions, and failures and events too old to count. */
  cleanUp(): void {
    for (const attempts of [
      this.#byPair,
      this.#byNetwork,
      this.#byName,
      this.#bySession,
      this.#byCode,
    ]) {
      attempts.cleanUp();
    }
    this.#twoStep.cleanUp();
    this.#resets.cleanUp();
    this.#sessions.cleanUp();
    this.#log.cleanUp();
  }
}
