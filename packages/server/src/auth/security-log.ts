/** @file What happened to an account's security: kept for its owner to read, and sent to them when it matters. */

import type { Clock } from "../shared/clock.js";
import type { SecurityEventRecord, SqliteStore } from "../store/index.js";

import type { Place } from "./place.js";

/** What can happen; the web app has the words for each. */
export type SecurityEvent =
  | "accountMade"
  | "signedIn"
  | "guessed"
  | "passwordChanged"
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

/** Sends an alert to a user's devices and email. */
export type SendAlert = (userId: string, alert: Alert) => void;

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
/** Guessing goes on for as long as someone likes, so it is noted once in a while. */
const GUESSED_EVERY_MS = 60 * 60 * 1000;
const SHOWN = 100;

const CHANGE_IT =
  "If this was not you, change your password in Settings, under Security.";
/** What to say about each event worth an alert, and what to do; the rest wait in the list. */
const ALERTS: Readonly<Partial<Record<SecurityEvent, Alert>>> = {
  signedIn: { title: "New sign-in to Waymark", body: CHANGE_IT },
  guessed: {
    title: "Wrong passwords for your Waymark account",
    body: "They did not get in, and have to wait longer after each try.",
  },
  passwordChanged: {
    title: "Your Waymark password was changed",
    body: "If this was not you, ask the owner of this server for help.",
  },
  tokenMade: {
    title: "A new API token can use your Waymark account",
    body: CHANGE_IT.replace(
      /\.$/,
      ", and revoke the token under Integrations.",
    ),
  },
};

/** Keeps the list and sends alerts. */
export class SecurityLog {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #send: SendAlert;

  constructor(store: SqliteStore, clock: Clock, send: SendAlert) {
    this.#store = store;
    this.#clock = clock;
    this.#send = send;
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
    if (event === "guessed") {
      const since = new Date(now.getTime() - GUESSED_EVERY_MS).toISOString();
      if ((this.#store.lastSecurityEvent(userId, event) ?? "") > since) {
        return null;
      }
    }
    const usual = event === "signedIn" && this.#isUsual(userId, place);
    this.#store.insertSecurityEvent(userId, {
      at: now.toISOString(),
      event,
      ...place,
    });
    const alert = ALERTS[event];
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
    this.#send(userId, alert);
  }

  /** Signing in again where one has signed in before is nothing to be told about. */
  #isUsual(userId: string, place: Place): boolean {
    return ["signedIn", "accountMade"].some((event) =>
      this.#store.hasSecurityEvent(userId, event, place),
    );
  }

  /** What happened lately, newest first. */
  list(userId: string): SecurityEventRecord[] {
    return this.#store.securityEvents(userId, SHOWN);
  }

  /** Forget what is long past. */
  cleanUp(): void {
    this.#store.deleteSecurityEvents(
      new Date(this.#clock.now().getTime() - KEEP_MS).toISOString(),
    );
  }
}
