/** @file What happened to an account's security: kept for its owner to read, and sent to them when it matters. */

import type { Clock } from "../shared/clock.ts";
import type {
  SecurityEventRecord,
  SqliteStore,
  SubscriptionRecord,
} from "../store/index.ts";
import type { Place } from "./place.ts";

/** What can happen; the web app has the words for each. */
export type SecurityEvent =
  | "accountMade"
  | "signedIn"
  | "guessed"
  | "passwordChanged"
  | "resetSent"
  | "resetMade"
  | "passwordReset"
  | "recoveryEmailSet"
  | "recoveryEmailRemoved"
  | "codeWrong"
  | "recoveryUsed"
  | "twoStepOn"
  | "twoStepOff"
  | "codesMade"
  | "deviceEnded"
  | "othersEnded"
  | "tokenMade"
  | "feedMade"
  | "webhookMade";

/** An alert, ready to send. */
export interface Alert {
  readonly title: string;
  readonly body: string;
}

/**
 * Sends an alert to a user's email, and to the devices they had before it happened: some may have
 * been signed out by it.
 */
export type SendAlert = (
  userId: string,
  alert: Alert,
  devices: readonly SubscriptionRecord[],
) => void;

/** What `SecurityLog` works with. */
export interface SecurityLogDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly send: SendAlert;
}

/** Keeps the list and sends alerts. */
export class SecurityLog {
  /** How many of each kind of event are kept, and listed in all. Guesses push out nothing else. */
  static readonly #kept = 1000;
  /** How long a place someone signed in from stays a usual one. */
  static readonly #usualMs = 90 * 24 * 60 * 60 * 1000;
  /** Guessing goes on for as long as someone likes, so it is noted once in a while. */
  static readonly #guesses: ReadonlySet<SecurityEvent> = new Set([
    "guessed",
    "codeWrong",
  ]);
  static readonly #guessedEveryMs = 60 * 60 * 1000;
  static readonly #changeIt =
    "If this was not you, change your password in Settings, under Security.";
  /** What to say about each event worth an alert, and what to do; the rest wait in the list. */
  static readonly #alerts: Readonly<Partial<Record<SecurityEvent, Alert>>> = {
    signedIn: { title: "New sign-in to Waymark", body: SecurityLog.#changeIt },
    guessed: {
      title: "Wrong passwords for your Waymark account",
      body: "They did not get in, and have to wait longer after each try.",
    },
    passwordChanged: {
      title: "Your Waymark password was changed",
      body: "If this was not you, ask the owner of this server for help.",
    },
    resetMade: {
      title: "The owner of this server can set your Waymark password",
      body: "They made a link for that. If you did not ask for one, talk to them.",
    },
    passwordReset: {
      title: "Your Waymark password was reset",
      body: "Every device was signed out. If this was not you, ask the owner of this server for help.",
    },
    recoveryEmailSet: {
      title: "Your Waymark recovery email was changed",
      body: "Links that set a new password go there now. If this was not you, change your password and then the address, in Settings under Security.",
    },
    recoveryEmailRemoved: {
      title: "Your Waymark recovery email was removed",
      body: SecurityLog.#changeIt,
    },
    codeWrong: {
      title: "Someone has your Waymark password",
      body: `They gave a wrong code and did not get in. ${SecurityLog.#changeIt}`,
    },
    recoveryUsed: {
      title: "A recovery code signed in to Waymark",
      body: SecurityLog.#changeIt,
    },
    twoStepOn: {
      title: "Two-step sign-in is on for your Waymark account",
      body: SecurityLog.#changeIt,
    },
    twoStepOff: {
      title: "Two-step sign-in is off for your Waymark account",
      body: SecurityLog.#changeIt,
    },
    tokenMade: {
      title: "A new API token can use your Waymark account",
      body: SecurityLog.#changeIt.replace(
        /\.$/,
        ", and revoke the token under Integrations.",
      ),
    },
  };

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #send: SendAlert;

  constructor({ store, clock, send }: SecurityLogDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#send = send;
  }

  /** Do something and note it, both or neither, and send the alert for it afterwards. */
  noting<T>(
    userId: string,
    events: SecurityEvent | readonly SecurityEvent[],
    place: Place,
    work: () => T,
  ): T {
    const { devices, result, alerts } = this.#store.transaction(() => ({
      devices: this.#devices(userId),
      result: work(),
      alerts: [events].flat().map((event) => this.note(userId, event, place)),
    }));
    for (const alert of alerts) {
      if (alert !== null) {
        this.#send(userId, alert, devices);
      }
    }
    return result;
  }

  /** Where a user gets notifications now. */
  #devices(userId: string): SubscriptionRecord[] {
    return this.#store.push.of(userId, this.#clock.now().toISOString());
  }

  /** Note an event, and tell its user when they should know at once. */
  record(userId: string, event: SecurityEvent, place: Place): void {
    const alert = this.note(userId, event, place);
    if (alert !== null) {
      this.tell(userId, alert);
    }
  }

  /** Note an event; returns the alert to send once it is sure to have happened, or null. */
  note(userId: string, event: SecurityEvent, place: Place): Alert | null {
    const now = this.#clock.now();
    if (SecurityLog.#guesses.has(event)) {
      const since = new Date(
        now.getTime() - SecurityLog.#guessedEveryMs,
      ).toISOString();
      // Wrong codes by place: the owner mistyping one must not hide someone who has the password.
      const where = event === "codeWrong" ? place : null;
      const last = this.#store.securityEvents.last(userId, event, where);
      if ((last ?? "") > since) {
        return null;
      }
    }
    // Mistyping a code at home is nothing to worry about either.
    const usual =
      (event === "signedIn" || event === "codeWrong") &&
      this.#isUsual(userId, place);
    this.#store.securityEvents.insert(userId, {
      at: now.toISOString(),
      event,
      ...place,
    });
    const alert = SecurityLog.#alerts[event];
    const device = place.device === "" ? "An unknown device" : place.device;
    return alert === undefined || usual
      ? null
      : {
          title: alert.title,
          body: `${device}, from ${place.address}. ${alert.body}`,
        };
  }

  /** Send an alert. */
  tell(userId: string, alert: Alert): void {
    this.#send(userId, alert, this.#devices(userId));
  }

  /** Signing in again where one has signed in before is nothing to be told about. */
  #isUsual(userId: string, place: Place): boolean {
    const since = new Date(
      this.#clock.now().getTime() - SecurityLog.#usualMs,
    ).toISOString();
    return ["signedIn", "recoveryUsed", "accountMade"].some(
      (event) =>
        (this.#store.securityEvents.last(userId, event, place) ?? "") >= since,
    );
  }

  /** What happened, newest first. */
  list(userId: string): SecurityEventRecord[] {
    return this.#store.securityEvents.of(userId, SecurityLog.#kept);
  }

  /** Forget what is long past. */
  cleanUp(): void {
    this.#store.securityEvents.deleteAllBut(SecurityLog.#kept);
  }
}
