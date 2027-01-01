/** @file Accounts and how people prove who they are: setup, invites, sign-in, and changing the password. */

import type { Clock } from "../shared/clock.ts";
import type { SecurityEventRecord, SqliteStore } from "../store/index.ts";
import { Accounts } from "./accounts.ts";
import { HomeAssistantAccounts } from "./home-assistant-accounts.ts";
import { OwnPassword } from "./own-password.ts";
import { PasswordGuesses } from "./password-guesses.ts";
import {
  PasswordResets,
  type RecoveryEmailStatus,
  type RecoveryMail,
} from "./password-resets.ts";
import { PasswordHasher } from "./password.ts";
import type { Place } from "./place.ts";
import { ProtectedSteps } from "./protected-steps.ts";
import { RecoveryAddresses } from "./recovery-addresses.ts";
import { Recovery } from "./recovery.ts";
import { SecurityLog, type SendAlert } from "./security-log.ts";
import { SessionStarts } from "./session-starts.ts";
import { Sessions, type Device } from "./sessions.ts";
import { SignIns } from "./sign-ins.ts";
import type { NewSession, SignedIn } from "./signed-in.ts";
import { TwoStepSettings } from "./two-step-settings.ts";
import { TwoStep, type TwoStepStatus } from "./two-step.ts";
import type { UserInitializer } from "./user-initializer.ts";

/** What an account's Security page shows. */
export interface SecurityReport {
  readonly twoStep: TwoStepStatus;
  readonly recoveryEmail: RecoveryEmailStatus;
  readonly devices: readonly Device[];
  readonly events: readonly SecurityEventRecord[];
}

/** What the service is told about the server it runs in. */
interface AuthOptions {
  readonly initialize: UserInitializer;
  /** Whether browsers reach this server over HTTPS only. */
  readonly overHttps: boolean;
  readonly sendAlert: SendAlert;
  readonly recoveryMail: RecoveryMail;
  /** Told what went wrong after a request was answered. */
  readonly onError: (error: unknown) => void;
}

/** What `AuthService` works with. */
export interface AuthServiceDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly options: AuthOptions;
}

/** Accounts, sign-in, and sessions for one instance. */
export class AuthService {
  /** New accounts. */
  readonly accounts: Accounts;
  /** The accounts of people whom Home Assistant signs in. */
  readonly homeAssistant: HomeAssistantAccounts;
  /** Signing in. */
  readonly signIns: SignIns;
  /** The password of whoever is signed in. */
  readonly password: OwnPassword;
  /** Whether an account asks for a code. */
  readonly twoStepSettings: TwoStepSettings;
  /** Ways back into an account. */
  readonly recovery: Recovery;
  /** Steps that change how an account is protected. */
  readonly steps: ProtectedSteps;

  readonly #store: SqliteStore;
  readonly #sessions: Sessions;
  readonly #log: SecurityLog;
  readonly #twoStep: TwoStep;
  readonly #resets: PasswordResets;
  readonly #addresses: RecoveryAddresses;

  constructor({ store, clock, options }: AuthServiceDependencies) {
    this.#store = store;
    const sessions = new Sessions({
      store,
      clock,
      overHttps: options.overHttps,
    });
    const log = new SecurityLog({ store, clock, send: options.sendAlert });
    const twoStep = new TwoStep(store, clock);
    const passwords = new PasswordHasher();
    const mail = options.recoveryMail;
    const { onError, initialize } = options;
    this.#sessions = sessions;
    this.#log = log;
    this.#twoStep = twoStep;
    const base = { store, clock, sessions, log, passwords, twoStep };
    const resets = new PasswordResets({ ...base, mail, onError });
    this.#resets = resets;
    const addresses = new RecoveryAddresses({ ...base, mail, resets, onError });
    this.#addresses = addresses;
    const guesses = new PasswordGuesses(store, passwords);
    const starts = new SessionStarts(log, sessions);
    this.steps = new ProtectedSteps(log, sessions);
    this.accounts = new Accounts({ ...base, starts, initialize });
    this.homeAssistant = new HomeAssistantAccounts({
      ...base,
      starts,
      initialize,
    });
    this.signIns = new SignIns({ ...base, starts, guesses });
    this.password = new OwnPassword({ ...base, guesses, resets });
    this.twoStepSettings = new TwoStepSettings({ ...base, steps: this.steps });
    this.recovery = new Recovery({
      ...base,
      resets,
      addresses,
      signIns: this.signIns,
    });
  }

  /** Whose session a token is, or null when it is unknown, expired, or not that of the user it has to be. */
  authenticate(
    token: string | undefined,
    place: Place,
    userId?: string,
  ): SignedIn | null {
    const session = this.#sessions.find(token, place, userId);
    const user =
      session === null ? null : this.#store.users.find({ id: session.userId });
    return session === null || user === null
      ? null
      : { user: SessionStarts.userOf(user), session };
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
      recoveryEmail: this.#addresses.status(user.id),
      devices: this.#sessions.list(session),
      events: this.#log.list(user.id),
    };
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

  /** Sign out everywhere, here too, all at once. */
  endAll({ user }: SignedIn, place: Place): void {
    this.#log.noting(user.id, "othersEnded", place, () => {
      this.#sessions.endAll(user.id);
    });
  }

  /** Remove expired sessions, and failures and events too old to count. */
  cleanUp(): void {
    this.signIns.cleanUp();
    this.password.cleanUp();
    this.#addresses.cleanUp();
    this.#twoStep.cleanUp();
    this.#resets.cleanUp();
    this.#sessions.cleanUp();
    this.#log.cleanUp();
  }
}
